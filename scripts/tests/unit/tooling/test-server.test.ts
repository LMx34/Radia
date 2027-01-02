// The test server (scripts/test-server/): reading each check's output into
// one shape, the fingerprint that lets agents reuse each other's results,
// the cache's rules (expiry, fresh runs, files changing mid-run), and the
// standard report.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseAudit,
  parseBuild,
  parseEslint,
  parseLockCheck,
  parsePassFail,
  parseRedCheck,
  parseTsc,
  parseVitest,
} from "../../../test-server/parse.mjs";
import { commitTree, diffTree, envHash, workingTreeTree } from "../../../test-server/fingerprint.mjs";
import { cacheKey, isFresh, Store } from "../../../test-server/store.mjs";
import { overallStatus, Runner } from "../../../test-server/runner.mjs";
import { createTools } from "../../../test-server/server.mjs";
import { renderRun } from "../../../test-server/report.mjs";
import { NOT_RUN, PRESETS, redCheckSteps, STEPS, ttlFor } from "../../../test-server/steps.mjs";

const ROOT = "C:/work/radia";

describe("reading each check's output", () => {
  it("lists every failed Vitest test with its file, line and first message line", () => {
    const report = {
      testResults: [
        {
          name: `${ROOT}/scripts/tests/unit/posts/likes.test.ts`,
          status: "failed",
          assertionResults: [
            { ancestorTitles: ["likes"], title: "counts once", status: "failed", failureMessages: ["AssertionError: expected 2 to be 1\n    at likes.test.ts:42:7"] },
            { ancestorTitles: ["likes"], title: "shows the owner", status: "passed" },
            { ancestorTitles: [], title: "later", status: "skipped" },
          ],
        },
        { name: `${ROOT}/scripts/tests/unit/posts/broken.test.ts`, status: "failed", message: "Cannot find module '@/x'", assertionResults: [] },
      ],
    };
    const { summary, failures } = parseVitest(report, ROOT);
    expect(summary).toBe("1 passed, 2 failed, 1 skipped");
    expect(failures[0]).toEqual({
      file: "scripts/tests/unit/posts/likes.test.ts",
      line: 42,
      test: "likes › counts once",
      message: "AssertionError: expected 2 to be 1",
    });
    expect(failures[1]).toMatchObject({ file: "scripts/tests/unit/posts/broken.test.ts", test: "(the whole file didn't load)" });
  });

  it("reads ESLint errors (not warnings) as failures, and counts both", () => {
    const report = [
      {
        filePath: `${ROOT}\\src\\features\\posts\\card.tsx`,
        messages: [
          { severity: 2, line: 12, ruleId: "no-unused-vars", message: "'x' is unused." },
          { severity: 1, line: 3, ruleId: "react/no-danger", message: "Careful." },
        ],
      },
    ];
    expect(parseEslint(report, ROOT)).toEqual({
      summary: "1 error(s), 1 warning(s)",
      failures: [{ file: "src/features/posts/card.tsx", line: 12, test: "no-unused-vars", message: "'x' is unused." }],
    });
  });

  it("reads tsc's errors with their file and line", () => {
    const output = "> tsc --noEmit\nsrc/config.ts(4,10): error TS2322: Type 'string' is not assignable to type 'number'.\n";
    expect(parseTsc(output)).toEqual({
      summary: "1 type error(s)",
      failures: [{ file: "src/config.ts", line: 4, test: "TS2322", message: "Type 'string' is not assignable to type 'number'." }],
    });
  });

  it("reads PASS and FAIL lines, with a FAIL's indented details and its section", () => {
    const output = ["Friends", "  PASS  a friend sees your pick", "  FAIL  a stranger can't see it", "        got    1 row", "        wanted 0 rows", "  PASS  last"].join("\n");
    expect(parsePassFail(output)).toEqual({
      summary: "2 passed, 1 failed",
      failures: [{ file: "Friends", line: null, test: "a stranger can't see it", message: "got    1 row | wanted 0 rows" }],
    });
  });

  it("reads the red check's verdict and its problems", () => {
    const output = [
      "assertion   new  scripts/tests/unit/a.test.ts › counts",
      "crash       new  scripts/tests/unit/b.test.ts › (the whole file)",
      "",
      "Red check: FAILED (expected every test to fail on an assertion)",
      "  - scripts/tests/unit/b.test.ts › (the whole file): fails for the wrong reason, crash (Cannot find module)",
    ].join("\n");
    const { summary, failures } = parseRedCheck(output);
    expect(summary).toBe("FAILED (expected every test to fail on an assertion) · 1 assertion, 1 crash");
    expect(failures).toEqual([
      { file: "scripts/tests/unit/b.test.ts", line: null, test: "(the whole file)", message: "fails for the wrong reason, crash (Cannot find module)" },
    ]);
  });

  it("says when the red check could only go by titles in a file", () => {
    const output = "Titles only: scripts/tests/unit/a.test.ts (couldn't list main's tests: Cannot find module)\npass        old  a › b\n\nRed check: passed (1 result(s), all failing for the right reason)";
    expect(parseRedCheck(output).summary).toContain("older tests told by title only in scripts/tests/unit/a.test.ts");
  });

  it("reads the lock check, the audit and a failed build", () => {
    expect(parseLockCheck("Lock check: FAILED (1 problem)\n  - scripts/tests/x.test.ts changed after the lock").failures[0].message).toBe(
      "scripts/tests/x.test.ts changed after the lock",
    );
    expect(parseAudit("…\n1 low severity vulnerability\n").summary).toBe("1 low severity vulnerability");
    const build = parseBuild("Creating an optimized build\nFailed to compile.\n./src/app/page.tsx:7:3\nType error: nope", true);
    expect(build.failures[0]).toMatchObject({ file: "src/app/page.tsx", line: 7 });
  });
});

describe("the cache", () => {
  const base = { step: "unit", tree: "abc", env: "e1", node: "v26.14.0" };

  it("gives the same key for the same code, whatever order the test files come in", () => {
    expect(cacheKey({ ...base, args: { files: ["b.ts", "a.ts"] } })).toBe(cacheKey({ ...base, args: { files: ["a.ts", "b.ts"] } }));
    expect(cacheKey({ ...base, node: "v26.14.9" })).toBe(cacheKey(base));
  });

  it("gives a different key when the code, the env files, Node, the step or what else it depends on changes", () => {
    const key = cacheKey(base);
    expect(cacheKey({ ...base, tree: "abd" })).not.toBe(key);
    expect(cacheKey({ ...base, env: "e2" })).not.toBe(key);
    expect(cacheKey({ ...base, node: "v24.1.0" })).not.toBe(key);
    expect(cacheKey({ ...base, step: "lint" })).not.toBe(key);
    expect(cacheKey({ ...base, extra: ["head:123"] })).not.toBe(key);
  });

  it("treats a result as good until it expires, and never a stale one", () => {
    const now = Date.parse("2026-12-15T10:00:00Z");
    expect(isFresh({ expiresAt: null }, now)).toBe(true);
    expect(isFresh({ expiresAt: "2026-12-15T10:30:00Z" }, now)).toBe(true);
    expect(isFresh({ expiresAt: "2026-12-15T09:59:00Z" }, now)).toBe(false);
    expect(isFresh({ expiresAt: null, stale: true }, now)).toBe(false);
    expect(isFresh(null, now)).toBe(false);
  });

  it("lets shared database results last 2 hours, local ones a day, and code-only checks as long as the code is the same", () => {
    expect(ttlFor("db-shared", {})).toBe(120);
    expect(ttlFor("db", {})).toBe(24 * 60);
    expect(ttlFor("red-check", { files: ["scripts/tests/unit/a.test.ts"] })).toBeNull();
    expect(ttlFor("unit", {})).toBeNull();
    expect(ttlFor("feed-position", {})).toBe(30);
    expect(PRESETS["gate-db"]).toContain("db");
    expect(PRESETS.gate).not.toContain("db");
  });

  it("sums up a run: stale beats failed beats warned", () => {
    expect(overallStatus([{ status: "pass" }, { status: "warn" }])).toBe("passed with warnings");
    expect(overallStatus([{ status: "pass" }, { status: "fail" }])).toBe("failed");
    expect(overallStatus([{ status: "fail" }, { status: "pass", stale: true }])).toBe("stale");
    expect(overallStatus([{ status: "pass" }])).toBe("passed");
  });

  it("doesn't count a supporting check's failure, but does count one that couldn't run", () => {
    expect(overallStatus([{ status: "fail", supporting: true }, { status: "pass" }])).toBe("passed");
    expect(overallStatus([{ status: "fail", supporting: true }, { status: "fail" }])).toBe("failed");
    expect(overallStatus([{ status: "error", supporting: true }, { status: "error" }])).toBe("failed");
  });

  it("runs the database rules once, before a red check that includes them, and not otherwise", () => {
    const rules = "scripts/tests/database/rules.mjs";
    const unit = "scripts/tests/unit/a.test.ts";
    const dir = resolve("/work/radia"); // absolute on Windows and Linux alike
    expect(redCheckSteps({ dir, expect: "fail", files: [unit] })).toEqual([{ step: "red-check", args: { expect: "fail", files: [unit] } }]);
    expect(redCheckSteps({ dir, expect: "fail", files: [unit, rules.replaceAll("/", "\\")] })).toEqual([
      { step: "db", args: {}, supporting: true },
      { step: "red-check", args: { expect: "fail", files: [unit, rules] }, after: "db" },
    ]);
    expect(redCheckSteps({ dir, expect: "fail", files: [rules], sharedDb: true })[0].step).toBe("db-shared");
    for (const same of [`./${rules}`, `${dir}/${rules}`, "scripts/tests/../tests/database/rules.mjs", "scripts/tests/database/Rules.mjs"]) {
      expect(redCheckSteps({ dir, expect: "fail", files: [same] }), same).toEqual(redCheckSteps({ dir, expect: "fail", files: [rules] }));
    }
  });
});

describe("the fingerprint and the runner, in a temporary repository", () => {
  let repo = "";
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "radia-test-server-"));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("config", "core.autocrlf", "false");
    write(".gitignore", "ignored/\n");
    write("a.txt", "one\n");
    git("add", "-A");
    git("commit", "-q", "-m", "start");
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it("matches the commit when nothing has changed, and covers new untracked files but not ignored ones", () => {
    const clean = workingTreeTree(repo);
    expect(clean).toBe(commitTree(repo, "HEAD"));
    write("ignored/notes.txt", "x");
    expect(workingTreeTree(repo)).toBe(clean);
    write("b.txt", "two\n");
    expect(workingTreeTree(repo)).not.toBe(clean);
  });

  it("gives a base plus a diff the same fingerprint as the working tree it came from", () => {
    write("a.txt", "one\nchanged\n");
    write("new.txt", "brand new\n");
    const tree = workingTreeTree(repo);
    git("add", "-A");
    const diff = git("diff", "--cached", "--binary", "HEAD");
    git("reset", "-q");
    expect(diffTree(repo, "HEAD", diff)).toBe(tree);
    expect(() => diffTree(repo, "HEAD", "diff --git a/zzz b/zzz\n--- a/zzz\n+++ b/zzz\n@@ -1 +1 @@\n-x\n+y\n")).toThrow(/doesn't apply/);
  });

  it("doesn't touch the real index or the files", () => {
    write("b.txt", "two\n");
    workingTreeTree(repo);
    expect(git("status", "--porcelain")).toBe("?? b.txt");
  });

  it("hashes the env files without storing them", () => {
    const before = envHash(repo);
    write(".env.development.local", "SECRET=1");
    expect(envHash(repo)).not.toBe(before);
    expect(envHash(repo)).not.toContain("SECRET");
  });

  // These start real Node processes, which take more than Vitest's default
  // 5 seconds when the whole suite runs at once.
  it("runs a check once, then hands its result back for the same code, and runs it again when asked with a reason", { timeout: 60_000 }, async () => {
    const store = new Store(join(repo, "ignored", "runs"));
    const runner = new Runner({ projectDir: repo, store });
    // A review script is the simplest check to run in a bare repository.
    write("ignored/check.mjs", 'console.log("  PASS  works");');
    const step = { step: "review", args: { path: "ignored/check.mjs" }, extra: { reviewFolderHash: "h1" } };

    const first = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
    expect(first.status).toBe("passed");
    expect(first.steps[0]).toMatchObject({ status: "pass", cached: false, summary: "1 passed" });

    const second = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
    expect(second.steps[0]).toMatchObject({ status: "pass", cached: true, fromRun: first.id });

    const fresh = await runner.start({ dir: repo, kind: "review", steps: [step], fresh: { review: "the database was reset" } }).done;
    expect(fresh.steps[0]).toMatchObject({ cached: false, freshReason: "the database was reset" });

    write("a.txt", "different code\n");
    const changed = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
    expect(changed.steps[0].cached).toBe(false);
    expect(changed.tree).not.toBe(first.tree);
  });

  it("marks a result stale, and doesn't keep it, when the files change while it runs", { timeout: 60_000 }, async () => {
    const store = new Store(join(repo, "ignored", "runs"));
    const runner = new Runner({ projectDir: repo, store });
    write("ignored/edit.mjs", `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(repo, "a.txt"))}, "edited\\n");\nconsole.log("  PASS  ran");`);
    const step = { step: "review", args: { path: "ignored/edit.mjs" }, extra: { reviewFolderHash: "h2" } };
    const run = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
    expect(run.status).toBe("stale");
    expect(run.steps[0].stale).toBe(true);
    expect(store.getResult(run.steps[0].key)).toBeNull();
    expect(renderRun(run)).toMatch(/Not recorded: the code changed during the run/);
  });

  describe("the database rules", () => {
    const usual = { db: STEPS.db.command, red: STEPS["red-check"].command };
    afterEach(() => {
      STEPS.db.command = usual.db;
      STEPS["red-check"].command = usual.red;
    });
    const setUp = (script: string) => {
      write("src/config.ts", "export {};\n");
      write("ignored/rules.mjs", script);
      STEPS.db.command = () => ({ node: ["ignored/rules.mjs"] });
      const runner = new Runner({ projectDir: repo, store: new Store(join(repo, "ignored", "runs")) });
      return (steps: { step: string }[]) => runner.start({ dir: repo, kind: "checks", steps }).done;
    };

    it("keep their result when other code changes, and run again when something they read does", { timeout: 60_000 }, async () => {
      const go = setUp('console.log("  PASS  works");');
      const first = await go([{ step: "db" }]);
      expect(first.steps[0]).toMatchObject({ status: "pass", cached: false });

      write("src/page.tsx", "a different page\n");
      expect((await go([{ step: "db" }])).steps[0]).toMatchObject({ cached: true, fromRun: first.id });

      write("supabase/migrations/1_new.sql", "select 1;\n");
      expect((await go([{ step: "db" }])).steps[0].cached).toBe(false);
    });

    it("aren't stale when other code changes while they run, but are when something they read does", { timeout: 60_000 }, async () => {
      const edit = (path: string) => `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(repo, path))}, "edited\\n");\nconsole.log("  PASS  ran");`;
      expect((await setUp(edit("a.txt"))([{ step: "db" }])).status).toBe("passed");
      write("supabase/migrations/1_new.sql", "select 1;\n"); // so there's no result to reuse
      const run = await setUp(edit("src/config.ts"))([{ step: "db" }]);
      expect(run.status).toBe("stale");
    });

    it("don't keep a result when this computer couldn't run them, and stop the red check that needs it", { timeout: 60_000 }, async () => {
      const go = setUp(`process.exit(${NOT_RUN});`);
      const run = await go(redCheckSteps({ dir: ROOT, expect: "fail", files: ["scripts/tests/database/rules.mjs"] }));
      expect(run.status).toBe("failed");
      expect(run.steps.map((s) => s.status)).toEqual(["error", "error"]);
      expect((await go([{ step: "db" }])).steps[0].cached).toBe(false);
    });

    it("run once for several red checks, each judging that run", { timeout: 60_000 }, async () => {
      const go = setUp('console.log("  FAIL  not built yet");\nprocess.exit(1);');
      write("ignored/red.mjs", 'console.log(`Red check: passed (${process.env.RADIA_DB_RESULT})`);');
      STEPS["red-check"].command = (c: { before: object }) => ({ node: ["ignored/red.mjs"], env: { RADIA_DB_RESULT: JSON.stringify(c.before) } });
      const rules = "scripts/tests/database/rules.mjs";
      const writer = await go(redCheckSteps({ dir: ROOT, expect: "fail", files: [rules] }));
      expect(writer.status).toBe("passed");
      expect(writer.steps[0]).toMatchObject({ step: "db", status: "fail", cached: false });
      expect(writer.steps[1].summary).toContain('"passed":false');
      expect(renderRun(writer)).toMatch(/^Run \S+: PASSED/);

      const reviewer = await go(redCheckSteps({ dir: ROOT, expect: "fail", files: [rules, "scripts/tests/unit/a.test.ts"] }));
      expect(reviewer.steps[0]).toMatchObject({ cached: true, fromRun: writer.id });
      expect(reviewer.steps[1].cached).toBe(false);
    });

    it("make a looked-up red check expire with them", { timeout: 60_000 }, async () => {
      setUp('console.log("  PASS  works");');
      STEPS["red-check"].command = () => ({ node: ["ignored/rules.mjs"] });
      const store = new Store(join(repo, "ignored", "runs"));
      const runner = new Runner({ projectDir: repo, store });
      const tools = createTools({ projectDir: repo, store, runner });
      const asked = { expect: "pass" as const, files: ["scripts/tests/database/rules.mjs"] };
      const run = await runner.start({ dir: repo, kind: "red-check", steps: redCheckSteps({ dir: repo, ...asked }) }).done;
      const line = async () => (await tools.lookup.handler({ red_check: asked })).content[0].text.split("\n").find((l: string) => l.includes("red check"));
      expect(await line()).toMatch(/✓ red check/);
      store.saveResult({ ...store.getResult(run.steps[0].key), expiresAt: new Date(Date.now() - 1000).toISOString() });
      expect(await line()).toMatch(/⌛ red check/);
    });
  });

  it("doesn't keep a check that timed out, so the next request runs it again", { timeout: 60_000 }, async () => {
    const store = new Store(join(repo, "ignored", "runs"));
    const runner = new Runner({ projectDir: repo, store });
    write("ignored/slow.mjs", "setTimeout(() => {}, 20_000);");
    const step = { step: "review", args: { path: "ignored/slow.mjs" }, extra: { reviewFolderHash: "h3" } };
    const usual = STEPS.review.timeoutMinutes;
    STEPS.review.timeoutMinutes = 0.02; // about a second
    try {
      const first = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
      expect(first.steps[0].status).toBe("error");
      expect(store.getResult(first.steps[0].key)).toBeNull();
      const second = await runner.start({ dir: repo, kind: "review", steps: [step] }).done;
      expect(second.steps[0].cached).toBe(false);
    } finally {
      STEPS.review.timeoutMinutes = usual;
    }
  });
});

describe("the standard report", () => {
  const run = {
    id: "20261215-143201-7f3a",
    branch: "ben/x",
    head: "40afc01aaaaaaa",
    tree: "3f9a1c2d4e5f6a7b",
    dirty: true,
    worktree: ".",
    status: "failed",
    requestedBy: "code-reviewer",
    steps: [
      { step: "lint", label: "lint", args: {}, status: "pass", seconds: 12, summary: "0 error(s)", cached: true, fromRun: "20261215-140000-aaaa", finishedAt: "2026-12-15T04:00:00Z" },
      {
        step: "unit",
        label: "unit tests",
        args: {},
        status: "fail",
        seconds: 4,
        summary: "310 passed, 1 failed",
        failures: [{ file: "scripts/tests/unit/posts/likes.test.ts", line: 42, test: "likes › counts once", message: "AssertionError: expected 2 to be 1" }],
      },
    ],
  };

  it("shows the code, each check, where a reused result came from, and each failure's place", () => {
    const text = renderRun(run, { now: Date.parse("2026-12-15T04:31:00Z") });
    expect(text).toMatch(/^Run 20261215-143201-7f3a: FAILED \(unit tests\)/);
    expect(text).toMatch(/Code: ben\/x @ 40afc01 \+ uncommitted changes · fingerprint 3f9a1c2d4e5f/);
    expect(text).toMatch(/✓ lint .*\[reused from run 20261215-140000-aaaa, 31 min ago\]/);
    expect(text).toMatch(/✗ unit tests .*310 passed, 1 failed/);
    expect(text).toMatch(/1\. scripts\/tests\/unit\/posts\/likes\.test\.ts:42 › likes › counts once\n\s+AssertionError: expected 2 to be 1/);
    expect(text).toMatch(/get_log\(\{ run_id: "20261215-143201-7f3a", step: "unit"/);
  });
});
