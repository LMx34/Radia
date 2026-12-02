// Works out the album colour (for the Feed's tints) of picks saved before
// colours existed, or when the cover couldn't be fetched. For each pick
// without one, it downloads the album cover from Spotify's image server,
// finds its main colour (see src/features/pick/album-colour.ts) and saves it. It never
// deletes anything, and leaves picks that already have a colour alone.
//
// Run it with: npm run colours:backfill               (the TEST database)
//         or:  npm run colours:backfill -- --live     (the live database)
// Add --dry-run to only report what it would do.

import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { mainColour } from "../../src/features/pick/album-colour.ts";
import { liveSettings, scriptSettings } from "../lib/env-files.mjs";

const LIVE = process.argv.includes("--live");
const DRY_RUN = process.argv.includes("--dry-run");

// Without --live, only the test settings (see env-files.mjs).
const liveEnv = liveSettings();
const env = scriptSettings({ live: LIVE });
const IS_LIVE = env.NEXT_PUBLIC_SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"]) {
  if (!env[name]) {
    console.error(`${name} is missing from the settings file.`);
    process.exit(1);
  }
}
console.log(`${DRY_RUN ? "DRY RUN on" : "Filling in album colours on"} the ${IS_LIVE ? "LIVE" : "TEST"} database.\n`);

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// The same steps as the app's server (src/features/pick/album-art.ts).
async function albumColour(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
    .resize(32, 32, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return mainColour(data, info.channels);
}

const { data: picks, error } = await admin
  .from("picks")
  .select("id, album_art_url")
  .is("album_colour", null)
  .not("album_art_url", "is", null)
  .order("reveal_at", { ascending: false });
if (error) throw new Error(`Couldn't read picks: ${error.message}`);
console.log(`${picks.length} pick(s) with a cover but no colour yet.`);

let saved = 0;
let failed = 0;
for (const pick of picks) {
  const colour = await albumColour(pick.album_art_url).catch(() => null);
  if (!colour) {
    failed += 1;
    continue;
  }
  if (!DRY_RUN) {
    const { error: saveError } = await admin.from("picks").update({ album_colour: colour }).eq("id", pick.id);
    if (saveError) throw new Error(`Couldn't save a colour: ${saveError.message}`);
  }
  saved += 1;
}

// Counts only: never which songs (some may not be revealed yet).
console.log(`\nDone: ${saved} colour(s) ${DRY_RUN ? "worked out (nothing saved)" : "saved"}, ${failed} cover(s) couldn't be read.`);
process.exitCode = failed > 0 && saved === 0 && picks.length > 0 ? 1 : 0;
