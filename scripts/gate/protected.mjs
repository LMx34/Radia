// The files that decide whether checks pass. Once a /feature or /refactor
// has locked its tests, none of these may change on that branch: weakening a
// check is as bad as editing a locked test. Used by lock-check.mjs and the
// test-lock hook (.claude/hooks/test-lock.mjs).

// Paths (a trailing "/" means everything inside that folder).
export const CHECK_MACHINERY = [
  "vitest.config.mts",
  "eslint.config.mjs",
  "tsconfig.json",
  "scripts/lib/vitest.mjs",
  "scripts/tests/unit/support/",
  "scripts/gate/",
  "scripts/local-db/",
  "scripts/lib/env-files.mjs",
  "scripts/lib/lock.mjs",
  "scripts/test-server/",
  ".github/workflows/",
];

// package.json scripts that the checks run.
export const CHECK_SCRIPTS = [
  "lint",
  "typecheck",
  "test",
  "test:logic",
  "test:time",
  "test:device",
  "test:previews",
  "test:colours",
  "test:db",
  "gate",
  "red-check",
  "lock-check",
];

// Where locked tests live: a lock commit may only touch files in here.
export const TEST_ROOT = "scripts/tests/";

// The subject every lock commit starts with.
export const LOCK_PREFIX = "test(lock):";

// Is `path` (repo-relative, forward slashes) one of `paths`?
export function matchesAny(path, paths) {
  return paths.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));
}
