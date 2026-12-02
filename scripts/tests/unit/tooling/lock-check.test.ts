// The lock check (scripts/gate/lock-check.mjs): once /feature or /refactor
// has locked its approved tests, neither they nor the checks themselves may
// change on that branch.
import { describe, expect, it } from "vitest";
import { findLock, lockProblems, parseHashBlock } from "../../../gate/lock-check.mjs";

const A = "a".repeat(40);
const B = "b".repeat(40);
const LOCKED = "scripts/tests/unit/posts/crown.test.ts";
const SCRIPTS = { test: "node scripts/lib/vitest.mjs run", lint: "eslint" };

const clean = {
  lockFiles: [LOCKED],
  changedLockedFiles: [] as string[],
  filesChangedSinceLock: ["src/features/posts/crown.ts"],
  scriptsAtLock: SCRIPTS,
  scriptsNow: SCRIPTS,
  approvedHashes: null as Map<string, string> | null,
  lockedBlobs: new Map([[LOCKED, A]]),
};

describe("finding the lock commit", () => {
  it("takes the newest commit whose subject starts test(lock):", () => {
    const commits = [
      { sha: "3", subject: "Crown the most-liked post" },
      { sha: "2", subject: "test(lock): most-liked crown" },
      { sha: "1", subject: "test(lock): an older lock" },
    ];
    expect(findLock(commits)?.sha).toBe("2");
    expect(findLock([{ sha: "1", subject: "tests for the crown" }])).toBeNull();
  });
});

describe("reading the approved hashes", () => {
  it("reads blob IDs and paths from a tdd-lock block in a pull request's text", () => {
    const body = `## Test review\nAPPROVE\n<!-- tdd-lock\n${A}  ${LOCKED}\n${B}  scripts/tests/unit/posts/other.test.ts\n-->\nmore text`;
    expect([...parseHashBlock(body)!]).toEqual([
      [LOCKED, A],
      ["scripts/tests/unit/posts/other.test.ts", B],
    ]);
  });

  it("returns null when there's no block", () => {
    expect(parseHashBlock("## What changed\nNothing locked here.")).toBeNull();
    expect(parseHashBlock(undefined)).toBeNull();
  });
});

describe("the problems", () => {
  it("finds none when only the code changed after the lock", () => {
    expect(lockProblems(clean)).toEqual([]);
  });

  it("refuses a locked test that changed, committed or not", () => {
    expect(lockProblems({ ...clean, changedLockedFiles: [LOCKED] })).toEqual([
      `${LOCKED} is a locked test, but it has changed since the lock commit.`,
    ]);
  });

  it("refuses a lock commit that contains anything but tests", () => {
    const problems = lockProblems({ ...clean, lockFiles: [LOCKED, "src/features/posts/crown.ts"] });
    expect(problems).toEqual([expect.stringMatching(/^The lock commit changes src\/features\/posts\/crown\.ts/)]);
  });

  it("refuses changes to the check machinery after the lock, each file once", () => {
    const problems = lockProblems({
      ...clean,
      filesChangedSinceLock: [
        "vitest.config.mts",
        "scripts/tests/unit/support/fake-supabase.ts",
        ".github/workflows/ci.yml",
        "scripts/gate/run.mjs",
        "vitest.config.mts",
        "src/app/page.tsx",
      ],
    });
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).toMatch(/vitest\.config\.mts.*\n.*fake-supabase/);
  });

  it("refuses a changed, added or removed test script in package.json", () => {
    expect(lockProblems({ ...clean, scriptsNow: { ...SCRIPTS, test: "echo ok" } })).toEqual([
      `package.json's "test" script has changed since the tests were locked.`,
    ]);
    expect(lockProblems({ ...clean, scriptsNow: { lint: "eslint" } })).toHaveLength(1);
    expect(lockProblems({ ...clean, scriptsNow: { ...SCRIPTS, typecheck: "true" } })).toHaveLength(1);
  });

  it("allows other package.json scripts to change", () => {
    expect(lockProblems({ ...clean, scriptsNow: { ...SCRIPTS, dev: "next dev --turbo" } })).toEqual([]);
  });

  describe("with the test-reviewer's hashes", () => {
    it("passes when every locked file matches its approved hash", () => {
      expect(lockProblems({ ...clean, approvedHashes: new Map([[LOCKED, A]]) })).toEqual([]);
    });

    it("refuses a locked file that isn't the approved version (a rewritten lock commit)", () => {
      expect(lockProblems({ ...clean, approvedHashes: new Map([[LOCKED, B]]) })).toEqual([
        `${LOCKED} isn't the version the test-reviewer approved.`,
      ]);
    });

    it("refuses locked files that weren't approved, and approved files that weren't locked", () => {
      const problems = lockProblems({ ...clean, approvedHashes: new Map([["scripts/tests/unit/x.test.ts", A]]) });
      expect(problems).toHaveLength(2);
      expect(problems[0]).toMatch(/didn't approve it/);
      expect(problems[1]).toMatch(/isn't in the lock commit/);
    });
  });
});
