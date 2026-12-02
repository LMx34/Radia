// Runs the browser checks. Headless Microsoft Edge clicks through Radia as
// temporary test accounts (deleted afterwards), checking each page and
// saving screenshots in .browser-shots/ (which Git ignores).
//
// It needs Microsoft Edge (the one built into Windows) and, for the test
// database, the local dev server running (`npm run dev` in another terminal).
//
//   npm run test:browser                    every check: local server, TEST database
//   npm run test:browser -- feed-flow       just the named ones
//   npm run test:browser -- --live          the ones that are safe on the live site
//
// The kit itself is edge-kit.mjs; each *-flow / *-check file is one scenario.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectDir = fileURLToPath(new URL("../../..", import.meta.url));
const LIVE = process.argv.includes("--live");
const LIVE_SITE = "https://radia-omega.vercel.app";

const TEST_FLOWS = [
  "home-check",
  "password-check",
  "pick-flow",
  "feed-flow",
  "tints-flow",
  "streaks-flow",
  "lock-ins-flow",
  "people-flow",
  "first-friends-flow",
  "comments-flow",
  "likes-flow",
  "pull-refresh-flow",
  "photo-flow",
  "back-check",
  "friends-flow",
  "friend-requests-flow",
  "notifications-flow",
  "preview-flow",
  "reveal-check",
  "setup-flow",
  "resume-flow",
];
// Not in the list: reveal-moment-check, which watches the countdown reach
// zero and needs the dev server in its one-minute test mode
// (DEV_REVEAL_EVERY_MINUTES=1 npm run dev). Run it by name.
// These only create temporary accounts (deleted afterwards) and don't
// depend on the test database's settings.
const LIVE_FLOWS = [
  "home-check",
  "password-check",
  "back-check",
  "live-invite-check",
  "friend-requests-flow",
  "live-notifications-check",
  "setup-check",
];

const named = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const flows = named.length ? named : LIVE ? LIVE_FLOWS : TEST_FLOWS;

function run(flow) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        fileURLToPath(new URL(`./${flow}.mjs`, import.meta.url)),
        projectDir,
        fileURLToPath(new URL(`../../../.browser-shots/${LIVE ? "live" : "test"}/${flow}`, import.meta.url)),
      ],
      { env: { ...process.env, ...(LIVE ? { RADIA_BASE_URL: LIVE_SITE, ALLOW_LIVE: "1" } : {}) } },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => resolve({ code, output }));
  });
}

console.log(`Browser checks against ${LIVE ? LIVE_SITE : "the local dev server (TEST database)"}\n`);
let failedFlows = 0;
for (const flow of flows) {
  const { code, output } = await run(flow);
  const lines = output.split(/\r?\n/);
  const passed = lines.filter((line) => line.startsWith("PASS")).length;
  const failed = lines.filter((line) => line.startsWith("FAIL"));
  const crashed = code !== 0 && failed.length === 0;
  if (code !== 0) failedFlows += 1;
  console.log(`${flow.padEnd(21)} ${passed} passed, ${failed.length} failed${crashed ? " (stopped early)" : ""}`);
  for (const line of failed) console.log(`    ${line}`);
  // Any error that stopped it (shown even when some checks had already failed).
  const errors = lines.filter((line) => /Error|Timed out/.test(line)).slice(0, 3);
  if (code !== 0 && errors.length) console.log(errors.map((line) => `    ${line.trim()}`).join("\n"));
}
console.log(failedFlows === 0 ? "\nAll browser checks passed." : `\n${failedFlows} scenario(s) had problems.`);
process.exitCode = failedFlows === 0 ? 0 : 1;
