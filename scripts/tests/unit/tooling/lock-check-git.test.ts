// The lock check run for real (scripts/gate/lock-check.mjs) against small
// Git histories in a temporary folder: re-locks, merges from main, changes
// hidden in a merge commit, uncommitted edits and the approved hashes.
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

describe("lock-check against real Git histories", () => {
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
