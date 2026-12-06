// Fills in whether each pick's song is explicit (picks.music, version 2; see
// src/lib/music/schema.ts), for picks saved before Radia kept it.
//
// For each pick whose song details don't say yet, it asks Spotify for the
// song, one at a time and a second apart, and saves the details again with
// `explicit` added. It changes nothing else: not the pick's other columns, not
// the rest of its song details, and not a pick whose song has changed in the
// meantime. A song Spotify doesn't answer for stays "not known" (no badge).
// It prints counts only, never songs or names.
//
// Run it with: npm run explicit:backfill               (the TEST database)
//         or:  npm run explicit:backfill -- --live     (the live database)
// Add --dry-run to only report what it would do.

import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createJiti } from "jiti";
import { liveSettings, scriptSettings } from "../lib/env-files.mjs";

// The app's own TypeScript, loaded with its "@/" paths.
const jiti = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } });
const { SongDetails } = await jiti.import("@/lib/music/schema");

const LIVE = process.argv.includes("--live");
const DRY_RUN = process.argv.includes("--dry-run");
const GAP_MS = 1000; // between Spotify requests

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
console.log(`${DRY_RUN ? "DRY RUN on" : "Filling in explicit songs on"} the ${IS_LIVE ? "LIVE" : "TEST"} database.\n`);

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

// Whether Spotify marks the song explicit, or null if it doesn't answer. If
// Spotify says to slow down, it waits as long as asked (up to a minute), once.
async function spotifyExplicit(token, trackId, retry = true) {
  if (!/^[0-9A-Za-z]{1,64}$/.test(trackId)) return null;
  const response = await fetch(`https://api.spotify.com/v1/tracks/${trackId}?market=AU`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (response?.status === 429 && retry) {
    await wait(Math.min(60, Number(response.headers.get("Retry-After")) || 5) * 1000);
    return spotifyExplicit(token, trackId, false);
  }
  if (!response?.ok) return null;
  const track = await response.json().catch(() => null);
  return typeof track?.explicit === "boolean" ? track.explicit : null;
}

const { data: picks, error } = await admin
  .from("picks")
  .select("id, spotify_track_id, music")
  .not("music", "is", null)
  .order("reveal_at", { ascending: false });
if (error) throw new Error(`Couldn't read picks: ${error.message}`);

const counts = { known: 0, explicit: 0, clean: 0, noAnswer: 0, unreadable: 0, changed: 0 };
const toFill = [];
for (const pick of picks) {
  const details = SongDetails.parse(pick.music);
  if (!details) counts.unreadable += 1;
  else if (details.explicit !== null) counts.known += 1;
  else toFill.push({ pick, details });
}
console.log(
  `${picks.length} pick(s) with song details: ${counts.known} already say, ${toFill.length} to look up, ` +
    `${counts.unreadable} unreadable (left alone).`,
);

const token = toFill.length ? await spotifyToken() : null;
for (const [index, { pick, details }] of toFill.entries()) {
  if (index > 0) await wait(GAP_MS);
  const explicit = await spotifyExplicit(token, details.spotifyId);
  if (explicit === null) {
    counts.noAnswer += 1;
    continue;
  }
  const { v: _version, ...rest } = details.toJSON();
  const music = SongDetails.create({ ...rest, explicit }).toJSON();
  if (!DRY_RUN) {
    // Only if the pick still has the same song, and still doesn't say.
    const { data: saved, error: saveError } = await admin
      .from("picks")
      .update({ music })
      .eq("id", pick.id)
      .eq("spotify_track_id", pick.spotify_track_id)
      .is("music->>explicit", null)
      .select("id");
    if (saveError) throw new Error(`Couldn't save song details: ${saveError.message}`);
    if (!saved?.length) {
      counts.changed += 1;
      continue;
    }
  }
  counts[explicit ? "explicit" : "clean"] += 1;
}

const filled = counts.explicit + counts.clean;
console.log(
  `\nDone: ${filled} pick(s) ${DRY_RUN ? "would be" : "were"} filled in (${counts.explicit} explicit, ${counts.clean} not), ` +
    `${counts.noAnswer} Spotify didn't answer for (no badge), ${counts.changed} changed in the meantime (left alone).` +
    (DRY_RUN ? " Nothing was saved." : ""),
);
