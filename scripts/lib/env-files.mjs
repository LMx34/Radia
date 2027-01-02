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
// - `npm run test:db` passes the local test database's settings in
//   RADIA_LOCAL_DB_… (scripts/local-db/test-db.mjs). They only ever count for
//   an address on this computer, and never with --live.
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

// The local test database's settings, or null if this isn't a local run.
/** @param {Record<string, string | undefined>} [vars] */
export function localSettings(vars = process.env) {
  const url = vars.RADIA_LOCAL_DB_URL;
  if (!url) return null;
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
// ones (or stop), or the local database's when `npm run test:db` gives them.
export function scriptSettings({ live = false, projectDir = PROJECT_DIR } = {}) {
  return live ? liveSettings(projectDir) : (localSettings() ?? testSettings(projectDir));
}
