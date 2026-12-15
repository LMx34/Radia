// Every check the test server can run: what it runs, how its output is read,
// and how long a result stays valid for the same code.
//
// `ttlMinutes: null` means a result is valid for as long as the code is the
// same (the fingerprint covers it). Checks that also depend on something
// outside the code get an expiry:
//   - the shared test database (test:db, red-check on rules.mjs, review tests)
//     can change under you when someone else applies a migration: 2 hours;
//   - the dev server or a preview (notifications, browser, link previews): 30 minutes;
//   - npm audit's advice changes daily: 24 hours.
// `extraKey` lists what else a result depends on besides the code: lock-check
// reads the branch's commits, red-check compares with main.
import {
  parseAudit,
  parseBuild,
  eslintListing,
  parseEslint,
  parseLockCheck,
  parsePassFail,
  parseRedCheck,
  parseTsc,
  parseVitest,
  tail,
} from "./parse.mjs";

export const DATABASE_TTL = 120;
export const LIVE_SERVER_TTL = 30;

const NODE_SCRIPT = ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"];

/** @type {Record<string, any>} */
export const STEPS = {
  lint: {
    label: "lint",
    // .review-tests/ is git-ignored, so it's outside the fingerprint (and CI
    // never sees it): leave it out, or a reviewer's script would change the result.
    command: (c) => ({
      npm: ["run", "lint", "--", "--ignore-pattern", ".review-tests/**", "--format", "json", "--output-file", c.artifact("eslint.json")],
    }),
    read: (c) => parseEslint(c.json("eslint.json"), c.dir),
    // ESLint writes JSON only, so the log gets a readable list of every message.
    detail: (c) => eslintListing(c.json("eslint.json"), c.dir),
    ttlMinutes: null,
    timeoutMinutes: 10,
  },
  typecheck: {
    label: "typecheck",
    command: () => ({ npm: ["run", "typecheck"] }),
    read: (c) => parseTsc(c.output),
    ttlMinutes: null,
    timeoutMinutes: 10,
  },
  unit: {
    label: "unit tests",
    // `files` narrows the run to some test files (a different cache entry).
    command: (c) => ({
      node: ["scripts/lib/vitest.mjs", "run", "--reporter=default", "--reporter=json", `--outputFile.json=${c.artifact("vitest.json")}`, ...(c.args.files ?? [])],
    }),
    read: (c) => parseVitest(c.json("vitest.json"), c.dir),
    ttlMinutes: null,
    timeoutMinutes: 10,
  },
  logic: {
    label: "logic tests",
    command: () => ({ npm: ["run", "test:logic"] }),
    read: (c) => parsePassFail(c.output),
    ttlMinutes: null,
    timeoutMinutes: 10,
  },
  build: {
    label: "build",
    command: () => ({ npm: ["run", "build"], env: { NEXT_TELEMETRY_DISABLED: "1" } }),
    read: (c) => parseBuild(c.output, c.code !== 0),
    ttlMinutes: null,
    timeoutMinutes: 15,
  },
  "lock-check": {
    label: "lock check",
    command: () => ({ npm: ["run", "lock-check"] }),
    read: (c) => parseLockCheck(c.output),
    ttlMinutes: null,
    extraKey: (k) => [`head:${k.head}`, `main:${k.main}`],
    timeoutMinutes: 5,
  },
  audit: {
    label: "audit",
    command: () => ({ npm: ["audit", "--audit-level=high"] }),
    read: (c) => parseAudit(c.output),
    ttlMinutes: 24 * 60,
    warnOnly: true,
    timeoutMinutes: 5,
  },
  db: {
    label: "database rules",
    command: () => ({ npm: ["run", "test:db"] }),
    read: (c) => parsePassFail(c.output),
    ttlMinutes: DATABASE_TTL,
    timeoutMinutes: 20,
  },
  "red-check": {
    label: "red check",
    command: (c) => ({ npm: ["run", "red-check", "--", "--expect", c.args.expect, ...c.args.files] }),
    read: (c) => parseRedCheck(c.output),
    // The database rules script runs against the shared test project.
    ttlMinutes: (args) => (args.files.some((f) => f.includes("tests/database/")) ? DATABASE_TTL : null),
    extraKey: (k) => [`main:${k.main}`],
    timeoutMinutes: 20,
  },
  notifications: {
    label: "test:notifications",
    command: (c) => ({ npm: ["run", "test:notifications", ...dashed(c.args.args)] }),
    read: (c) => parsePassFail(c.output),
    ttlMinutes: LIVE_SERVER_TTL,
    timeoutMinutes: 15,
  },
  "feed-position": {
    label: "test:feed-position",
    command: (c) => ({ npm: ["run", "test:feed-position", ...dashed(c.args.args)] }),
    read: (c) => parsePassFail(c.output),
    ttlMinutes: LIVE_SERVER_TTL,
    timeoutMinutes: 15,
  },
  "link-previews": {
    label: "test:link-previews",
    command: (c) => ({ npm: ["run", "test:link-previews", ...dashed(c.args.args)] }),
    read: (c) => parsePassFail(c.output),
    ttlMinutes: LIVE_SERVER_TTL,
    timeoutMinutes: 15,
  },
  review: {
    label: "review test",
    // A code-reviewer's own script in .review-tests/: run with Node. Its
    // folder's contents are part of the key (Git ignores that folder, so
    // the fingerprint doesn't cover it).
    command: (c) => ({ node: [...NODE_SCRIPT, c.args.path] }),
    read: (c) => {
      const parsed = parsePassFail(c.output);
      if (parsed.summary || c.code === 0) return parsed;
      return { summary: "", failures: [{ file: c.args.path, line: null, test: "(whole script)", message: tail(c.output, 15) }] };
    },
    ttlMinutes: DATABASE_TTL,
    extraKey: (k) => [`folder:${k.reviewFolderHash}`],
    timeoutMinutes: 20,
  },
};

const dashed = (args) => (args?.length ? ["--", ...args] : []);

// Named groups of steps for run_checks, matching `npm run gate`'s options.
export const PRESETS = {
  fast: ["lint", "typecheck", "unit"],
  gate: ["lint", "typecheck", "unit", "logic", "build", "lock-check", "audit"],
  "gate-db": ["lint", "typecheck", "unit", "logic", "build", "lock-check", "db", "audit"],
  "no-build": ["lint", "typecheck", "unit", "logic", "lock-check", "audit"],
};

// The steps run_checks accepts by name (the others have their own tools).
export const CHECK_STEPS = ["lint", "typecheck", "unit", "logic", "build", "lock-check", "audit", "db"];

export function ttlFor(step, args) {
  const ttl = STEPS[step].ttlMinutes;
  return typeof ttl === "function" ? ttl(args) : ttl;
}
