// Switches `npm run dev` and the test scripts between the shared test project
// and your own local Supabase (Docker), by swapping `.env.development.local`.
//
// Usage:
//   npm run db:use -- local   use the local stack (`npx supabase start` first)
//   npm run db:use -- test    go back to the shared test project
//   npm run db:use            say which one is in use
//
// The first time it switches to local, it keeps your test settings in
// `.env.supabase-test` (Git ignores every .env file). The local settings come
// from `npx supabase status`, plus every non-Supabase setting (Spotify and so
// on) from your test settings, and anything in `.env.supabase-local-extra`
// (settings you want only locally, such as a Spotify OAuth app's keys).
//
// It never prints a key, and never reads or writes `.env.local` (live).

import { execSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { liveSettings } from "../lib/env-files.mjs";

const PROJECT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const ACTIVE = join(PROJECT_DIR, ".env.development.local");
const TEST_COPY = join(PROJECT_DIR, ".env.supabase-test");
const LOCAL_EXTRA = join(PROJECT_DIR, ".env.supabase-local-extra");
const LOCAL_MARK = "# RADIA_DATABASE=local";

const SUPABASE_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_DB_URL",
  "SUPABASE_DB_PASSWORD", // the test project's; never copied into the local settings
];

const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : null);
const isLocal = (text) => text?.startsWith(LOCAL_MARK) ?? false;

function stop(message) {
  console.error(`Stopped: ${message}`);
  process.exit(1);
}

// Keeps the test settings safe before the active file is replaced.
function keepTestCopy() {
  const active = read(ACTIVE);
  if (active && !isLocal(active)) copyFileSync(ACTIVE, TEST_COPY);
  if (!existsSync(TEST_COPY)) stop(".env.supabase-test is missing, so there are no test settings to go back to.");
}

function localStatus() {
  let output;
  try {
    // One fixed command string: Windows needs a shell to find npx.
    output = execSync("npx supabase status -o env", {
      cwd: PROJECT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    stop("the local stack isn't running. Start Docker Desktop, then run `npx supabase start`.");
  }
  const status = parseEnv(output);
  const pick = (...names) => names.map((name) => status[name]).find(Boolean);
  const local = {
    NEXT_PUBLIC_SUPABASE_URL: pick("API_URL"),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pick("PUBLISHABLE_KEY", "ANON_KEY"),
    SUPABASE_SECRET_KEY: pick("SECRET_KEY", "SERVICE_ROLE_KEY"),
    SUPABASE_DB_URL: pick("DB_URL"),
  };
  const missing = Object.keys(local).filter((name) => !local[name]);
  if (missing.length) stop(`\`supabase status\` didn't give ${missing.join(", ")}.`);
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(local.NEXT_PUBLIC_SUPABASE_URL)) {
    stop("`supabase status` gave an address that isn't on this computer.");
  }
  return local;
}

const line = (name, value) => `${name}=${JSON.stringify(value)}`;

function switchToLocal() {
  keepTestCopy();
  const local = localStatus();
  if (local.NEXT_PUBLIC_SUPABASE_URL === liveSettings(PROJECT_DIR).NEXT_PUBLIC_SUPABASE_URL) {
    stop("the local address matches the live project's.");
  }
  const test = parseEnv(read(TEST_COPY));
  const others = Object.entries(test).filter(([name]) => !SUPABASE_KEYS.includes(name));
  const extra = read(LOCAL_EXTRA);
  const text = [
    LOCAL_MARK,
    "# Written by `npm run db:use -- local`. Don't edit: change .env.supabase-local-extra",
    "# and run it again. `npm run db:use -- test` puts the test settings back.",
    "",
    "# Your local Supabase (Docker)",
    ...Object.entries(local).map(([name, value]) => line(name, value)),
    "",
    "# From your test settings",
    ...others.map(([name, value]) => line(name, value)),
    ...(extra ? ["", "# From .env.supabase-local-extra", extra.trim()] : []),
    "",
  ].join("\n");
  writeFileSync(ACTIVE, text);
  console.log(`Now using your local Supabase (${local.NEXT_PUBLIC_SUPABASE_URL}).`);
  console.log("Restart `npm run dev` if it's running. Studio is at http://127.0.0.1:54323.");
}

function switchToTest() {
  if (!isLocal(read(ACTIVE))) {
    console.log("Already using the shared test project.");
    return;
  }
  if (!existsSync(TEST_COPY)) stop(".env.supabase-test is missing.");
  copyFileSync(TEST_COPY, ACTIVE);
  console.log("Now using the shared test project. Restart `npm run dev` if it's running.");
}

const choice = process.argv[2];
if (choice === "local") switchToLocal();
else if (choice === "test") switchToTest();
else if (!choice) {
  console.log(isLocal(read(ACTIVE)) ? "Using your local Supabase." : "Using the shared test project.");
} else stop(`unknown choice "${choice}". Use local or test.`);
