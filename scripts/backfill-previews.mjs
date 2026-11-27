// Finds 30-second previews for picks saved before previews existed (or when
// iTunes didn't answer). For each pick without one, it gets the song's
// length from Spotify, looks the song up on iTunes (matching the title,
// artist and length; see src/lib/song-previews.ts) and saves the preview's
// address. It never deletes anything, and leaves picks that already have a
// preview alone. iTunes allows about 20 searches a minute, so it waits a few
// seconds between songs.
//
// Run it with: npm run previews:backfill               (the TEST database)
//         or:  npm run previews:backfill -- --live     (the live database)
// Add --dry-run to only report what it would do.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { findPreviewUrl } from "../src/lib/song-previews.ts";

const LIVE = process.argv.includes("--live");
const DRY_RUN = process.argv.includes("--dry-run");

function readEnvFile(name) {
  const file = fileURLToPath(new URL(`../${name}`, import.meta.url));
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}
const liveEnv = readEnvFile(".env.local");
const env = LIVE ? liveEnv : { ...liveEnv, ...readEnvFile(".env.development.local") };
const IS_LIVE = env.NEXT_PUBLIC_SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"]) {
  if (!env[name]) {
    console.error(`${name} is missing from .env.development.local or .env.local.`);
    process.exit(1);
  }
}
console.log(`${DRY_RUN ? "DRY RUN on" : "Filling in previews on"} the ${IS_LIVE ? "LIVE" : "TEST"} database.\n`);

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

// The song's length on Spotify, which helps pick the right version on iTunes.
async function spotifyLength(token, trackId) {
  const response = await fetch(`https://api.spotify.com/v1/tracks/${trackId}?market=AU`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const track = await response.json();
  return typeof track.duration_ms === "number" ? track.duration_ms : null;
}

const { data: picks, error } = await admin
  .from("picks")
  .select("id, spotify_track_id, track_name, artist_name")
  .is("preview_url", null)
  .order("reveal_at", { ascending: false });
if (error) throw new Error(`Couldn't read picks: ${error.message}`);
console.log(`${picks.length} pick(s) without a preview.`);

const token = picks.length ? await spotifyToken() : null;
let found = 0;
let missing = 0;
for (const [index, pick] of picks.entries()) {
  // Up to two searches per song (the Australian store, then the US one).
  if (index > 0) await new Promise((resolve) => setTimeout(resolve, 7000));
  const durationMs = await spotifyLength(token, pick.spotify_track_id);
  const previewUrl = await findPreviewUrl({ trackName: pick.track_name, artistName: pick.artist_name, durationMs });
  // Song names only on the test database; the live one just gets counts.
  const label = IS_LIVE ? `Pick ${index + 1}` : `"${pick.track_name}" by ${pick.artist_name}`;
  if (!previewUrl) {
    missing += 1;
    console.log(`  ${label}: no preview found`);
    continue;
  }
  found += 1;
  if (!DRY_RUN) {
    const { error: saveError } = await admin.from("picks").update({ preview_url: previewUrl }).eq("id", pick.id);
    if (saveError) throw new Error(`Couldn't save a preview: ${saveError.message}`);
  }
  console.log(`  ${label}: preview ${DRY_RUN ? "found" : "saved"}`);
}

console.log(`\nDone: ${found} preview(s) ${DRY_RUN ? "found (nothing saved)" : "saved"}, ${missing} without a match.`);
