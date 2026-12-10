// Adds a Midweek Mix prompt that's open for only a few minutes, so the mix can
// be tried without waiting for a Tuesday. It only ever uses the TEST project:
// there's no --live, and it stops if the test settings are missing or point at
// the live project.
//
// Usage:
//   npm run mix:test-prompt                        open now, for 10 minutes
//   npm run mix:test-prompt -- --minutes 3         open now, for 3 minutes
//   npm run mix:test-prompt -- --opens-in 2        opens in 2 minutes
//   npm run mix:test-prompt -- --prompt "A song…"  with your own text
//
// The test project is shared, and a new prompt becomes the current mix for
// everyone using it, until a newer one opens.

import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { liveSettings, testSettings, testSettingsProblem } from "../lib/env-files.mjs";

const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const MINUTE = 60 * 1000;
const WEEK = 7 * 24 * 60 * MINUTE;
const LONGEST = 1440; // minutes: a day
const LEAST = { "--minutes": 1, "--opens-in": 0 };

// Every prompt needs a Tuesday of its own. Test prompts use the ones up to
// this date, before Radia launched, so they never take a real prompt's.
const LAST_TEST_DATE = "2026-11-24";

/**
 * Why the script must not run with these arguments and the .env files in
 * `projectDir`, or null if it may.
 * @param {string[]} args
 * @param {string} [projectDir]
 * @returns {string | null}
 */
export function whyNotTestOnly(args, projectDir = PROJECT_DIR) {
  if (args.some((arg) => arg === "--live" || arg.startsWith("--live="))) {
    return "test prompts are only for the test project, so there's no --live.";
  }
  const problem = testSettingsProblem(projectDir);
  if (problem) return problem;
  // testSettingsProblem() compares the two addresses letter by letter, so also
  // catch the live one written another way (a slash at the end, capitals).
  const testHost = hostOf(testSettings(projectDir).NEXT_PUBLIC_SUPABASE_URL);
  if (!testHost) return "the test settings' NEXT_PUBLIC_SUPABASE_URL isn't a web address.";
  if (testHost === hostOf(liveSettings(projectDir).NEXT_PUBLIC_SUPABASE_URL)) {
    return "the test settings point at the live project.";
  }
  return null;
}

/** @param {string | undefined} url */
function hostOf(url) {
  return url && URL.canParse(url) ? new URL(url).host : null;
}

/**
 * The prompt to add. `taken` is the dates other prompts already have.
 * @param {{ now: Date, minutes?: number, opensIn?: number, prompt?: string, taken: string[] }} options
 * @returns {{ opens_on: string, prompt: string, opens_at: string, closes_at: string }}
 */
export function testPromptRow({ now, minutes = 10, opensIn = 0, prompt = "Test prompt: a song for driving home at 2am", taken }) {
  checkMinutes("--minutes", minutes);
  checkMinutes("--opens-in", opensIn);
  const opensAt = now.getTime() + opensIn * MINUTE;
  return {
    opens_on: freeTuesday(taken),
    prompt,
    opens_at: new Date(opensAt).toISOString(),
    closes_at: new Date(opensAt + minutes * MINUTE).toISOString(),
  };
}

/** @param {keyof typeof LEAST} option @param {number} value */
function checkMinutes(option, value) {
  if (!Number.isInteger(value) || value < LEAST[option] || value > LONGEST) {
    throw new Error(`${option} must be a whole number of minutes from ${LEAST[option]} to ${LONGEST}.`);
  }
}

/** @param {string[]} taken */
function freeTuesday(taken) {
  const used = new Set(taken);
  let time = Date.parse(LAST_TEST_DATE);
  const date = () => new Date(time).toISOString().slice(0, 10);
  while (used.has(date())) time -= WEEK;
  return date();
}

/** @param {string | undefined} text */
function minutesFrom(text) {
  if (text === undefined) return undefined;
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

/** @param {string[]} args */
function readOptions(args) {
  try {
    return parseArgs({
      args,
      options: { minutes: { type: "string" }, "opens-in": { type: "string" }, prompt: { type: "string" } },
    }).values;
  } catch (error) {
    // Node stops "--minutes -5" and "--minutes" with no number itself, with a
    // message about its own syntax. Give the limits instead.
    checkMinutes("--minutes", error.message.includes("'--minutes") ? NaN : LONGEST);
    checkMinutes("--opens-in", error.message.includes("'--opens-in") ? NaN : LONGEST);
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const problem = whyNotTestOnly(args);
  if (problem) throw new Error(problem);

  const options = readOptions(args);
  const wanted = {
    minutes: minutesFrom(options.minutes),
    opensIn: minutesFrom(options["opens-in"]),
    prompt: options.prompt,
  };
  testPromptRow({ now: new Date(), ...wanted, taken: [] }); // stops on bad options before connecting

  const env = testSettings();
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: earlier, error: listError } = await db
    .from("mix_prompts")
    .select("opens_on")
    .lte("opens_on", LAST_TEST_DATE)
    .order("opens_on", { ascending: false });
  if (listError) throw new Error(`couldn't read the prompts: ${listError.message}`);

  const row = testPromptRow({ now: new Date(), ...wanted, taken: earlier.map((prompt) => prompt.opens_on) });
  const { error } = await db.from("mix_prompts").insert(row);
  if (error) throw new Error(`couldn't add the prompt: ${error.message}`);

  const time = (/** @type {string} */ iso) =>
    new Date(iso).toLocaleString("en-AU", {
      timeZone: "Australia/Brisbane",
      weekday: "long",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  console.log(`Added to the TEST project: "${row.prompt}"`);
  console.log(
    `${wanted.opensIn ? `It opens on ${time(row.opens_at)}` : "It's open now"} and closes on ${time(row.closes_at)} (Brisbane time).`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(`Stopped: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
