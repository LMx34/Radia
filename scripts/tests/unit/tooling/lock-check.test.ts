// The lock check (scripts/gate/lock-check.mjs): once /feature or /refactor
// has locked its approved tests, neither they nor the checks themselves may
// change on that branch. The pure parts are tested here; lock-check-git.test.ts
// runs the whole script against real Git histories.
import { describe, expect, it } from "vitest";
import { changedOnBranch, findLocks, lockedVersions, lockProblems, parseHashBlock } from "../../../gate/lock-check.mjs";

const A = "a".repeat(40);
const B = "b".repeat(40);
const LOCKED = "scripts/tests/unit/posts/crown.test.ts";

const clean = {
  locks: [{ sha: "1111111", subject: "test(lock): crown", files: [LOCKED] }],
  changedLockedFiles: [] as string[],
  changedMachinery: [] as string[],
  changedScripts: [] as string[],
  approvedHashes: null as Map<string, string> | null,
  lockedBlobs: new Map([[LOCKED, A]]),
};

describe("finding the lock commits", () => {
  it("takes every commit whose subject starts test(lock):, newest first", () => {
    const commits = [
      { sha: "4", subject: "Crown the most-liked post" },
      { sha: "3", subject: "test(lock): re-lock after the spec changed" },
      { sha: "2", subject: "tests for the crown" },
      { sha: "1", subject: "test(lock): most-liked crown" },
    ];
    expect(findLocks(commits).map((c) => c.sha)).toEqual(["3", "1"]);
    expect(findLocks([{ sha: "1", subject: "tests for the crown" }])).toEqual([]);
  });

  it("keeps every file from every lock locked, at its newest locked version", () => {
    const locks = [
      { sha: "new", files: ["scripts/tests/a.test.ts"] },
      { sha: "old", files: ["scripts/tests/a.test.ts", "scripts/tests/b.test.ts", "src/stub.ts"] },
    ];
    expect([...lockedVersions(locks)]).toEqual([
      ["scripts/tests/a.test.ts", "new"],
      ["scripts/tests/b.test.ts", "old"],
    ]);
  });
});

describe("telling the branch's own changes from main's", () => {
  it("counts a change only when it differs from both the lock and main", () => {
    expect(changedOnBranch({ atLock: "x", atBase: "x", now: "y" })).toBe(true);
    expect(changedOnBranch({ atLock: "x", atBase: "y", now: "y" })).toBe(false); // merged in from main
    expect(changedOnBranch({ atLock: "x", atBase: "y", now: "x" })).toBe(false); // unchanged
    expect(changedOnBranch({ atLock: "x", atBase: "x", now: null })).toBe(true); // deleted
    expect(changedOnBranch({ atLock: null, atBase: null, now: "new" })).toBe(true); // added
  });
});

describe("reading the approved hashes", () => {
  it("reads blob IDs and paths from a tdd-lock block, with Windows line endings too", () => {
    const body = `## Test review\r\nAPPROVE\r\n<!-- tdd-lock\r\n${A}  ${LOCKED}\r\n${B}  scripts/tests/unit/posts/other.test.ts\r\n-->\r\nmore`;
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

  it("reports changed locked tests, machinery and scripts", () => {
    const problems = lockProblems({
      ...clean,
      changedLockedFiles: [LOCKED],
      changedMachinery: ["vitest.config.mts"],
      changedScripts: ["test"],
    });
    expect(problems).toEqual([
      `${LOCKED} is a locked test, but it has changed since it was locked.`,
      "vitest.config.mts runs the checks, so it mustn't change on this branch after the tests are locked.",
      `package.json's "test" script has changed since the tests were locked.`,
    ]);
  });

  it("refuses a lock commit that contains anything but tests", () => {
    const problems = lockProblems({ ...clean, locks: [{ sha: "1111111", subject: "", files: [LOCKED, "src/features/posts/crown.ts"] }] });
    expect(problems).toEqual([expect.stringMatching(/^Lock commit 1111111 changes src\/features\/posts\/crown\.ts/)]);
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
      expect(problems[1]).toMatch(/isn't in any lock commit/);
    });
  });
});
