// Fills in picks.music (a pick's song details as versioned JSON; see
// src/lib/music/schema.ts) for picks saved before it existed.
//
// For each pick without it, it starts from the pick's own columns, adds the
// song's length, ISRC, artists and covers from Spotify, then looks the song
// up on iTunes (preview and Apple Music link) and Deezer (preview ID and
// link), with the same matching rules as the app. It only ever fills in
// `music`: it never changes or deletes the pick's other columns, and leaves
// picks that already have `music` alone. iTunes allows about 20 searches a
// minute, so it waits a few seconds between songs.
//
// Run it with: npm run music:backfill               (the TEST database)
//         or:  npm run music:backfill -- --live     (the live database)
// Add --dry-run to only report what it would do.

import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createJiti } from "jiti";
import { liveSettings, scriptSettings } from "../lib/env-files.mjs";

// The app's own TypeScript, loaded with its "@/" paths.
const jiti = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } });
const { SongDetails } = await jiti.import("@/lib/music/schema");
const { findOnItunes } = await jiti.import("@/lib/music/providers/itunes");
const { findOnDeezer } = await jiti.import("@/lib/music/providers/deezer");

const LIVE = process.argv.includes("--live");
const DRY_RUN = process.argv.includes("--dry-run");

// Without --live, only the test settings (see env-files.mjs).
const liveEnv = liveSettings();
const env = scriptSettings({ live: LIVE });
const IS_LIVE = env.NEXT_PUBLIC_SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"]) {
  if (!env[name]) {
    console.error(`${name} is missing from .env.development.local or .env.local.`);
    process.exit(1);
  }
}
console.log(`${DRY_RUN ? "DRY RUN on" : "Filling in song details on"} the ${IS_LIVE ? "LIVE" : "TEST"} database.\n`);

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function spotifyToken() {
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error(`Spotify didn't accept the app's keys (HTTP ${response.status}).`);
  return (await response.json()).access_token;
}

// The song on Spotify, or null if Spotify doesn't answer.
async function spotifyTrack(token, trackId) {
  if (!/^[0-9A-Za-z]{1,64}$/.test(trackId)) return null;
  const response = await fetch(`https://api.spotify.com/v1/tracks/${trackId}?market=AU`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  return response.ok ? await response.json() : null;
}

const { data: picks, error } = await admin
  .from("picks")
  .select("id, spotify_track_id, track_name, artist_name, album_name, album_art_url, spotify_url, preview_url")
  .is("music", null)
  .order("reveal_at", { ascending: false });
if (error) throw new Error(`Couldn't read picks: ${error.message}`);
console.log(`${picks.length} pick(s) without song details.`);

const token = picks.length ? await spotifyToken() : null;
const counts = { saved: 0, itunes: 0, deezer: 0, unreadable: 0 };
for (const [index, pick] of picks.entries()) {
  // Up to three searches per song (iTunes' two stores, then Deezer).
  if (index > 0) await new Promise((resolve) => setTimeout(resolve, 7000));
  // Song names only on the test database; the live one just gets counts.
  const label = IS_LIVE ? `Pick ${index + 1}` : `"${pick.track_name}" by ${pick.artist_name}`;

  const legacy = SongDetails.fromLegacyColumns(pick);
  if (!legacy) {
    counts.unreadable += 1;
    console.log(`  ${label}: its columns don't make valid song details, so it's left alone`);
    continue;
  }

  const track = await spotifyTrack(token, pick.spotify_track_id).catch(() => null);
  const images = track?.album?.images ?? [];
  const small = images.findLast((image) => (image.width ?? 0) >= 150) ?? images[0];
  const artists = track?.artists?.map((artist) => artist.name).filter(Boolean);
  const durationMs = typeof track?.duration_ms === "number" ? track.duration_ms : null;
  const isrc = typeof track?.external_ids?.isrc === "string" && track.external_ids.isrc ? track.external_ids.isrc : null;
  const query = { title: legacy.title, artists: legacy.artistLine, durationMs };

  const [itunes, deezer] = await Promise.all([findOnItunes(query), findOnDeezer({ ...query, isrc })]);

  // The cover only changes if Spotify gives one on its usual image server.
  const spotifyCover = images[0]?.url ? { large: images[0].url, small: small?.url ?? images[0].url } : null;
  let details;
  try {
    details = SongDetails.create({
      ...withoutVersion(legacy.toJSON()),
      artists: artists?.length ? artists : legacy.artists,
      durationMs,
      isrc,
      cover: spotifyCover && /^https:\/\/i\.scdn\.co\//.test(spotifyCover.large) && /^https:\/\/i\.scdn\.co\//.test(spotifyCover.small) ? spotifyCover : legacy.cover,
      links: {
        spotify: legacy.links.spotify,
        appleMusic: itunes?.appleMusicUrl ?? null,
        deezer: deezer?.deezerUrl ?? null,
      },
      previews: {
        // Keep the pick's own iTunes preview if iTunes finds nothing now.
        itunes: itunes?.previewUrl ?? legacy.previews.itunes,
        deezerId: deezer?.hasPreview ? deezer.deezerId : null,
      },
      explicit: typeof track?.explicit === "boolean" ? track.explicit : null,
    });
  } catch {
    // Spotify's extra details didn't pass the checks: use the pick's own.
    details = legacy;
  }

  const music = details.toJSON();
  if (music.previews.itunes) counts.itunes += 1;
  if (music.previews.deezerId) counts.deezer += 1;
  if (!DRY_RUN) {
    // Only if it's still empty, so a pick saved in the meantime keeps its own.
    const { error: saveError } = await admin.from("picks").update({ music }).eq("id", pick.id).is("music", null);
    if (saveError) throw new Error(`Couldn't save song details: ${saveError.message}`);
  }
  counts.saved += 1;
  const found = [music.previews.itunes && "iTunes preview", music.previews.deezerId && "Deezer preview"].filter(Boolean);
  console.log(`  ${label}: ${DRY_RUN ? "would save" : "saved"} (${found.join(" and ") || "no preview"})`);
}

console.log(
  `\nDone: ${counts.saved} pick(s) ${DRY_RUN ? "would get" : "got"} song details` +
    ` (${counts.itunes} with an iTunes preview, ${counts.deezer} with a Deezer preview),` +
    ` ${counts.unreadable} left alone.${DRY_RUN ? " Nothing was saved." : ""}`,
);

function withoutVersion(data) {
  const { v: _version, ...rest } = data;
  return rest;
}
