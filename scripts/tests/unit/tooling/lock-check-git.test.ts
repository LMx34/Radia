// The lock check run for real (scripts/gate/lock-check.mjs) against small
// Git histories in a temporary folder: re-locks, merges from main (including
// main's own changes to a locked test), changes hidden in a merge commit,
// uncommitted edits and the approved hashes.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const GATE = fileURLToPath(new URL("../../../gate/", import.meta.url));
let repo = "";

function git(...args: string[]) {
  const result = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}
function commit(message: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) write(path, text);
  git("add", "-A");
  git("commit", "-q", "-m", message);
}
function lockCheck(...args: string[]) {
  const result = spawnSync(process.execPath, [join(repo, "scripts/gate/lock-check.mjs"), "--base", "main", ...args], {
    cwd: repo,
    encoding: "utf8",
  });
  return { code: result.status, output: result.stdout + result.stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "radia-lock-check-"));
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "core.autocrlf", "false");
  cpSync(GATE, join(repo, "scripts/gate"), { recursive: true });
  commit("start", {
    "package.json": JSON.stringify({ scripts: { test: "vitest run", lint: "eslint" } }),
    "vitest.config.mts": "export default {};\n",
    "src/app.ts": "export const app = 1;\n",
  });
  git("switch", "-q", "-c", "ben/feat-demo");
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

// Each case runs real Git commands, which can take over Vitest's default
// 5 seconds on Windows when the whole suite runs at once.
describe("lock-check against real Git histories", { timeout: 60_000 }, () => {
  it("passes a branch with no lock commit, and one where only the code changed", () => {
    expect(lockCheck().code).toBe(0);
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n", "scripts/tests/b.test.ts": "b1\n" });
    commit("the code", { "src/app.ts": "export const app = 2;\n" });
    const result = lockCheck();
    expect(result.output).toMatch(/passed \(2 test file\(s\) locked in 1 lock commit/);
    expect(result.code).toBe(0);
  });

  it("catches a locked test edited after the lock, committed or not", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n" });
    write("scripts/tests/a.test.ts", "weaker\n");
    expect(lockCheck().output).toMatch(/a\.test\.ts is a locked test/);
    commit("weaken", {});
    expect(lockCheck().code).toBe(1);
  });

  it("keeps earlier locked files locked after a re-lock of only some of them", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n", "scripts/tests/b.test.ts": "b1\n" });
    commit("test(lock): re-lock a", { "scripts/tests/a.test.ts": "a2\n" });
    expect(lockCheck().code).toBe(0);
    commit("weaken b", { "scripts/tests/b.test.ts": "weaker\n" });
    const result = lockCheck();
    expect(result.output).toMatch(/b\.test\.ts is a locked test/);
    expect(result.code).toBe(1);
  });

  it("refuses a re-lock that deletes an earlier locked test", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n", "scripts/tests/b.test.ts": "b1\n" });
    git("rm", "-q", "scripts/tests/b.test.ts");
    git("commit", "-q", "-m", "test(lock): re-lock without b");
    const result = lockCheck();
    expect(result.output).toMatch(/deletes scripts\/tests\/b\.test\.ts, a locked test/);
    expect(result.code).toBe(1);
  });

  it("needs approved hashes for every locked file, at its newest locked version", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n", "scripts/tests/b.test.ts": "b1\n" });
    commit("test(lock): re-lock a", { "scripts/tests/a.test.ts": "a2\n" });
    const a2 = git("rev-parse", "HEAD:scripts/tests/a.test.ts");
    const b1 = git("rev-parse", "HEAD:scripts/tests/b.test.ts");
    const a1 = git("rev-parse", "HEAD~1:scripts/tests/a.test.ts");
    const block = (a: string) => `<!-- tdd-lock\r\n${a}  scripts/tests/a.test.ts\r\n${b1}  scripts/tests/b.test.ts\r\n-->`;
    expect(spawnSync(process.execPath, [join(repo, "scripts/gate/lock-check.mjs"), "--base", "main", "--pr-body-env", "BODY"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, BODY: block(a2) },
    }).status).toBe(0);
    const stale = spawnSync(process.execPath, [join(repo, "scripts/gate/lock-check.mjs"), "--base", "main", "--pr-body-env", "BODY"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, BODY: block(a1) },
    });
    expect(stale.stdout).toMatch(/a\.test\.ts isn't the version the test-reviewer approved/);
    const missing = spawnSync(process.execPath, [join(repo, "scripts/gate/lock-check.mjs"), "--base", "main", "--pr-body-env", "BODY"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, BODY: "no block here" },
    });
    expect(missing.stdout).toMatch(/no <!-- tdd-lock --> block/);
  });

  it("catches check machinery changed on the branch, including inside a merge commit", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n" });
    commit("loosen vitest", { "vitest.config.mts": "export default { exclude: ['**'] };\n" });
    expect(lockCheck().output).toMatch(/vitest\.config\.mts runs the checks/);
    git("revert", "--no-edit", "HEAD");
    expect(lockCheck().code).toBe(0);

    // A merge from main whose resolution also loosens the test config.
    git("switch", "-q", "main");
    commit("main moves on", { "src/other.ts": "x\n" });
    git("switch", "-q", "ben/feat-demo");
    git("merge", "-q", "--no-commit", "--no-ff", "main");
    write("vitest.config.mts", "export default { exclude: ['**'] };\n");
    git("add", "-A");
    git("commit", "-q", "--no-edit");
    expect(lockCheck().output).toMatch(/vitest\.config\.mts runs the checks/);
  });

  it("can't be fooled by a branch that rewrites the checker, when main's copy runs it (as CI does)", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n" });
    commit("weaken a, and the checker", {
      "scripts/tests/a.test.ts": "weaker\n",
      "scripts/gate/lock-check.mjs": "console.log('Lock check: passed');\n",
    });
    expect(lockCheck().output).toBe("Lock check: passed\n"); // the branch's own copy is fooled…

    const mainCopy = mkdtempSync(join(tmpdir(), "radia-main-gate-"));
    try {
      cpSync(GATE, join(mainCopy, "scripts/gate"), { recursive: true });
      const result = spawnSync(process.execPath, [join(mainCopy, "scripts/gate/lock-check.mjs"), "--base", "main"], {
        cwd: repo,
        encoding: "utf8",
      });
      // …but main's copy isn't.
      expect(result.stdout).toMatch(/a\.test\.ts is a locked test/);
      expect(result.stdout).toMatch(/scripts\/gate\/lock-check\.mjs runs the checks/);
      expect(result.status).toBe(1);
    } finally {
      rmSync(mainCopy, { recursive: true, force: true });
    }
  });

  it("allows machinery and script changes that arrive by merging main", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n" });
    git("switch", "-q", "main");
    commit("main tightens vitest", {
      "vitest.config.mts": "export default { strict: true };\n",
      "package.json": JSON.stringify({ scripts: { test: "vitest run --strict", lint: "eslint" } }),
    });
    git("switch", "-q", "ben/feat-demo");
    git("merge", "-q", "--no-edit", "main");
    const result = lockCheck();
    expect(result.output).toMatch(/passed/);
    expect(result.code).toBe(0);
  });

  it("catches a test script changed in package.json after the lock", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n" });
    commit("skip tests", { "package.json": JSON.stringify({ scripts: { test: "echo ok", lint: "eslint" } }) });
    expect(lockCheck().output).toMatch(/"test" script has changed/);
  });

  it("refuses a lock commit that contains code", () => {
    commit("test(lock): demo", { "scripts/tests/a.test.ts": "a1\n", "src/app.ts": "export const app = 3;\n" });
    expect(lockCheck().output).toMatch(/changes src\/app\.ts, but a lock commit may only contain tests/);
  });
});

// A test file several features share (like the database rules), which main
// changes after this branch has locked its own additions to it.
describe("a locked test that main changes too", { timeout: 60_000 }, () => {
  const SHARED = "scripts/tests/database/rules.mjs";
  const LINES = ["one", "two", "three", "four", "five", "six"];
  const text = (lines: string[]) => `${lines.join("\n")}\n`;
  const LOCKED = [...LINES, "the branch's check"];

  function lockOnBranch() {
    git("switch", "-q", "main");
    commit("main has the shared test", { [SHARED]: text(LINES) });
    git("switch", "-q", "ben/feat-demo");
    git("merge", "-q", "--ff-only", "main");
    commit("test(lock): demo", { [SHARED]: text(LOCKED) });
  }
  function onMain(message: string, lines: string[]) {
    git("switch", "-q", "main");
    commit(message, { [SHARED]: text(lines) });
    git("switch", "-q", "ben/feat-demo");
  }
  function mergeMain() {
    return spawnSync("git", ["merge", "-q", "--no-edit", "main"], { cwd: repo, encoding: "utf8" }).status;
  }
  function withApprovedHashes(body: string) {
    return spawnSync(process.execPath, [join(repo, "scripts/gate/lock-check.mjs"), "--base", "main", "--pr-body-env", "BODY"], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, BODY: body },
    });
  }

  it("accepts main's change, merged in automatically, and still matches the approved hashes", () => {
    lockOnBranch();
    const approved = git("rev-parse", `HEAD:${SHARED}`);
    onMain("main changes the first line", ["ONE", ...LINES.slice(1)]);
    expect(mergeMain()).toBe(0);
    expect(git("show", `HEAD:${SHARED}`)).toBe(text(["ONE", ...LOCKED.slice(1)]).trimEnd());

    const result = lockCheck();
    expect(result.output).toMatch(/passed \(1 test file\(s\) locked/);
    expect(result.code).toBe(0);
    const hashed = withApprovedHashes(`<!-- tdd-lock\n${approved}  ${SHARED}\n-->`);
    expect(hashed.stdout).toMatch(/matching the approved hashes/);
    expect(hashed.status).toBe(0);
  });

  it("accepts it after several merges of main", () => {
    lockOnBranch();
    onMain("main changes the first line", ["ONE", ...LINES.slice(1)]);
    expect(mergeMain()).toBe(0);
    commit("the code", { "src/app.ts": "export const app = 2;\n" });
    onMain("main changes the third line", ["ONE", "two", "THREE", ...LINES.slice(3)]);
    expect(mergeMain()).toBe(0);
    expect(lockCheck().code).toBe(0);
  });

  it("catches an edit slipped into the merge", () => {
    lockOnBranch();
    onMain("main changes the first line", ["ONE", ...LINES.slice(1)]);
    git("merge", "-q", "--no-commit", "--no-ff", "main");
    write(SHARED, text(["ONE", ...LINES.slice(1), "a weaker check"]));
    git("add", "-A");
    git("commit", "-q", "--no-edit");
    const result = lockCheck();
    expect(result.output).toMatch(/rules\.mjs is a locked test/);
    expect(result.code).toBe(1);
  });

  it("catches a conflict resolved by hand in the merge, which needs a re-lock", () => {
    lockOnBranch();
    onMain("main adds a check at the end", [...LINES, "main's check"]);
    expect(mergeMain()).not.toBe(0); // both added a last line
    write(SHARED, text([...LINES, "main's check", "the branch's check"]));
    git("add", "-A");
    git("commit", "-q", "--no-edit");
    expect(lockCheck().output).toMatch(/rules\.mjs is a locked test/);
    expect(lockCheck().code).toBe(1);
  });

  it("passes a conflicted merge that keeps the locked version, followed by a re-lock with main's change", () => {
    lockOnBranch();
    onMain("main adds a check at the end", [...LINES, "main's check"]);
    expect(mergeMain()).not.toBe(0);
    git("checkout", "--ours", "--", SHARED);
    git("add", "-A");
    git("commit", "-q", "--no-edit");
    expect(lockCheck().code).toBe(0);
    commit("test(lock): re-lock with main's check", { [SHARED]: text([...LINES, "main's check", "the branch's check"]) });
    expect(lockCheck().code).toBe(0);
  });

  it("only counts changes from main: not from another branch", () => {
    lockOnBranch();
    git("switch", "-q", "-c", "someone-else", "main");
    commit("another branch changes the first line", { [SHARED]: text(["ONE", ...LINES.slice(1)]) });
    git("switch", "-q", "ben/feat-demo");
    git("merge", "-q", "--no-edit", "someone-else");
    expect(lockCheck().output).toMatch(/rules\.mjs is a locked test/);
  });

  it("still catches an edit after merging main, committed or not", () => {
    lockOnBranch();
    onMain("main changes the first line", ["ONE", ...LINES.slice(1)]);
    expect(mergeMain()).toBe(0);
    write(SHARED, text(["ONE", ...LINES.slice(1), "a weaker check"]));
    expect(lockCheck().output).toMatch(/rules\.mjs is a locked test/);
    commit("weaken", {});
    expect(lockCheck().code).toBe(1);
  });

  it("still catches a branch edit made before a clean merge of main, which the merge carries along", () => {
    lockOnBranch();
    commit("weaken the last check", { [SHARED]: text([...LINES, "a weaker check"]) });
    onMain("main changes the first line", ["ONE", ...LINES.slice(1)]);
    expect(mergeMain()).toBe(0);
    expect(lockCheck().output).toMatch(/rules\.mjs is a locked test/);
  });

  it("reads the automatic merge right when another file conflicts", () => {
    lockOnBranch();
    commit("the code", { "src/app.ts": "export const app = 2;\n" });
    git("switch", "-q", "main");
    commit("main changes the code and the shared test", {
      "src/app.ts": "export const app = 3;\n",
      [SHARED]: text(["ONE", ...LINES.slice(1)]),
    });
    git("switch", "-q", "ben/feat-demo");
    expect(mergeMain()).not.toBe(0); // src/app.ts conflicts; the shared test merges cleanly
    write("src/app.ts", "export const app = 4;\n");
    git("add", "-A");
    git("commit", "-q", "--no-edit");
    expect(git("show", `HEAD:${SHARED}`)).toBe(text(["ONE", ...LOCKED.slice(1)]).trimEnd());
    expect(lockCheck().code).toBe(0);
  });

  it("doesn't take one of Git's merge options (-X theirs) for the automatic merge", () => {
    lockOnBranch();
    onMain("main adds a check at the end", [...LINES, "main's check"]);
    git("merge", "-q", "--no-edit", "-X", "theirs", "main"); // drops the branch's check
    expect(lockCheck().output).toMatch(/rules\.mjs is a locked test/);
  });

  it("fails when main moves a locked test, rather than stop guarding it", () => {
    lockOnBranch();
    git("switch", "-q", "main");
    git("mv", SHARED, "scripts/tests/database/rules-moved.mjs");
    git("commit", "-q", "-m", "main moves the shared test");
    git("switch", "-q", "ben/feat-demo");
    expect(mergeMain()).toBe(0);
    const result = lockCheck();
    expect(result.output).toMatch(/rules\.mjs is a locked test/);
    expect(result.code).toBe(1);
  });
});
