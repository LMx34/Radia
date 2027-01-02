// Every check the test server can run: what it runs, how its output is read,
// and how long a result stays valid for the same code.
//
// `ttlMinutes: null` means a result is valid for as long as the code is the
// same (the fingerprint covers it). Checks that also depend on something
// outside the code get an expiry:
//   - the shared test project (test:db -- --shared, review tests) can change
//     under you when someone else applies a migration: 2 hours;
//   - the local test database is built from this branch's migrations, so only
//     the date and time can change a result: 24 hours;
//   - the dev server or a preview (notifications, browser, link previews): 30 minutes;
//   - npm audit's advice changes daily: 24 hours.
// `extraKey` lists what else a result depends on besides the code: lock-check
// reads the branch's commits, red-check compares with main.
// `inputs` lists the only files a check reads. Its result is then kept for
// those files rather than for the whole code, so editing a page doesn't throw
// away a database result.
import { relative, resolve } from "node:path";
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
export const LOCAL_DATABASE_TTL = 24 * 60;
// A script's exit code for "this computer couldn't run me" (test-db.mjs).
export const NOT_RUN = 75;

// Everything the database rules read, apart from the database itself. A test
// checks that rules.mjs imports nothing outside this list.
export const DATABASE_INPUTS = [
  "scripts/tests/database/",
  "scripts/local-db/",
  "scripts/lib/",
  "src/config.ts",
  "src/features/reveal/weekly-time.ts",
  "supabase/migrations/",
  "package.json",
  "package-lock.json",
];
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
    inputs: DATABASE_INPUTS,
    usesEnvFiles: false,
    ttlMinutes: LOCAL_DATABASE_TTL,
    timeoutMinutes: 20,
  },
  "db-shared": {
    label: "database rules (shared)",
    command: () => ({ npm: ["run", "test:db", "--", "--shared"] }),
    read: (c) => parsePassFail(c.output),
    inputs: DATABASE_INPUTS,
    ttlMinutes: DATABASE_TTL,
    timeoutMinutes: 20,
  },
  "red-check": {
    label: "red check",
    // It judges the database rules from the run before it (`after`), which the
    // server made or already had, rather than running them a second time.
    command: (c) => ({
      npm: ["run", "red-check", "--", "--expect", c.args.expect, ...c.args.files],
      env: c.before ? { RADIA_DB_RESULT: JSON.stringify(c.before) } : {},
    }),
    read: (c) => parseRedCheck(c.output),
    ttlMinutes: null,
    extraKey: (k) => [`main:${k.main}`, ...(k.before ? [`database:${k.before}`] : [])],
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
export const CHECK_STEPS = ["lint", "typecheck", "unit", "logic", "build", "lock-check", "audit", "db", "db-shared"];

const repoPath = (dir, file) => relative(dir, resolve(dir, file.replaceAll("\\", "/"))).replaceAll("\\", "/");

const DATABASE_RULES = "scripts/tests/database/rules.mjs";

// The steps of a red check: the database rules first, if they're among its
// files. They're `supporting`: failing is often what a red check wants.
// However a file is named (./, absolute, other capitals), it's the same file.
/** @param {{ dir: string, expect: string, files: string[], sharedDb?: boolean }} request */
export function redCheckSteps({ dir, expect, files: given, sharedDb = false }) {
  const files = given.map((f) => repoPath(dir, f)).map((f) => (f.toLowerCase() === DATABASE_RULES ? DATABASE_RULES : f));
  const check = { step: "red-check", args: { expect, files } };
  if (!files.includes(DATABASE_RULES)) return [check];
  const database = sharedDb ? "db-shared" : "db";
  return [{ step: database, args: {}, supporting: true }, { ...check, after: database }];
}

export function ttlFor(step, args) {
  const ttl = STEPS[step].ttlMinutes;
  return typeof ttl === "function" ? ttl(args) : ttl;
}
