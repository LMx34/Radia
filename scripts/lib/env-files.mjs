// Which settings file a script uses, so a run meant for the test database can
// never reach the live one by accident.
//
// - With --live (co-owners only): the live settings, `.env.local`.
// - Otherwise: the test project's settings, `.env.development.local`, and
//   nothing else. If that file is missing, lacks the Supabase settings, or
//   points at the live project, the script stops. (Until 30 November 2026 the
//   scripts filled any gaps from `.env.local`, so a missing test file meant
//   the live database.)
//
// - The database rules are the exception: `npm run test:db` tells them which
//   database to use (databaseSettings below), this computer's own by default.
//
// `npm run dev` checks the same thing first (`check-test-settings.mjs`, the
// "predev" script), because Next.js would otherwise use `.env.local`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const TEST_FILE = ".env.development.local";
const LIVE_FILE = ".env.local";
const SUPABASE_SETTINGS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];

function readEnvFile(projectDir, name) {
  const file = join(projectDir, name);
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : null;
}

// The live project's settings (`.env.local`), or {} if there are none.
export function liveSettings(projectDir = PROJECT_DIR) {
  return readEnvFile(projectDir, LIVE_FILE) ?? {};
}

// Why the test settings can't be used, or null if they can.
export function testSettingsProblem(projectDir = PROJECT_DIR) {
  const test = readEnvFile(projectDir, TEST_FILE);
  if (!test) return `${TEST_FILE} is missing.`;
  const missing = SUPABASE_SETTINGS.filter((name) => !test[name]);
  if (missing.length) return `${TEST_FILE} has no ${missing.join(", ")}.`;
  if (test.NEXT_PUBLIC_SUPABASE_URL === liveSettings(projectDir).NEXT_PUBLIC_SUPABASE_URL) {
    return `${TEST_FILE} points at the live project.`;
  }
  return null;
}

// The test project's settings. Stops the script if they can't be used.
export function testSettings(projectDir = PROJECT_DIR) {
  const problem = testSettingsProblem(projectDir);
  if (problem) {
    console.error(
      `Stopped: ${problem}\n` +
        `Without --live, Radia's scripts and \`npm run dev\` use only the test database's settings (${TEST_FILE}), ` +
        `never the live ones (${LIVE_FILE}). See SETUP.md, step 3.`,
    );
    process.exit(1);
  }
  return readEnvFile(projectDir, TEST_FILE);
}

// The settings for the database rules, which must be told which database to
// use: RADIA_DB_TARGET is "local", "shared" or "live", and only
// scripts/local-db/test-db.mjs (npm run test:db) sets it. Without it they
// stop, so running the file directly can't reach a database nobody chose.
/** @param {{ vars?: Record<string, string | undefined>, projectDir?: string }} [options] */
export function databaseSettings({ vars = process.env, projectDir = PROJECT_DIR } = {}) {
  const target = vars.RADIA_DB_TARGET;
  if (target === "live") return liveSettings(projectDir);
  if (target === "shared") return testSettings(projectDir);
  if (target !== "local") throw new Error("Run the database rules with `npm run test:db`, which says which database they use.");
  const url = vars.RADIA_LOCAL_DB_URL ?? "";
  if (!URL.canParse(url) || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("RADIA_LOCAL_DB_URL must be an address on this computer.");
  }
  return {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: vars.RADIA_LOCAL_DB_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: vars.RADIA_LOCAL_DB_SECRET_KEY,
  };
}

// The settings for a script: the live ones with --live, otherwise the test
// ones (or stop).
export function scriptSettings({ live = false, projectDir = PROJECT_DIR } = {}) {
  return live ? liveSettings(projectDir) : testSettings(projectDir);
}
