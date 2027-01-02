// The red check (scripts/gate/red-check.mjs): telling a test that fails on
// an assertion from one that crashes, so /feature can prove its new tests
// fail for the right reason before any code exists.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyScript, classifyVitest, judge } from "../../../gate/red-check.mjs";
import { countTests, testsAt } from "../../../gate/main-tests.mjs";
import { PROJECT_DIR } from "../../../gate/npm.mjs";

const file = (path: string, assertionResults: object[], extra: object = {}) => ({
  name: join(PROJECT_DIR, path),
  status: "failed",
  message: "",
  assertionResults,
  ...extra,
});
const test = (title: string, status: string, failure?: string) => ({
  ancestorTitles: ["likes"],
  title,
  status,
  failureMessages: failure ? [failure] : [],
});

describe("classifying a Vitest report", () => {
  const report = {
    testResults: [
      file("scripts/tests/unit/posts/likes.test.ts", [
        test("counts a like", "failed", "AssertionError: expected 1 to be 2 // Object.is equality\n    at …"),
        test("refuses your own pick", "failed", "TypeError: Cannot read properties of undefined (reading 'id')"),
        test("already worked", "passed"),
        test("later", "skipped"),
      ]),
      file("scripts/tests/unit/posts/crown.test.ts", [], { message: "Cannot find module '@/features/posts/crown'" }),
    ],
  };

  it("sorts each test into assertion, wrong-error, pass or skipped, and a file that didn't load into crash", () => {
    const results = classifyVitest(report);
    expect(results.map((r) => [r.path, r.test, r.status])).toEqual([
      ["scripts/tests/unit/posts/likes.test.ts", "likes > counts a like", "assertion"],
      ["scripts/tests/unit/posts/likes.test.ts", "likes > refuses your own pick", "wrong-error"],
      ["scripts/tests/unit/posts/likes.test.ts", "likes > already worked", "pass"],
      ["scripts/tests/unit/posts/likes.test.ts", "likes > later", "skipped"],
      ["scripts/tests/unit/posts/crown.test.ts", "(the whole file)", "crash"],
    ]);
    expect(results[4].detail).toBe("Cannot find module '@/features/posts/crown'");
  });

  it("calls a test new when its file or its title isn't on main", () => {
    const onMain = (path: string) => (path.endsWith("likes.test.ts") ? 'it("already worked", …)' : null);
    const results = classifyVitest(report, onMain);
    expect(results.map((r) => r.isNew)).toEqual([true, true, false, true, true]);
  });

  it("treats an error in a file's hooks as a crash, even when its tests ran", () => {
    const results = classifyVitest({
      testResults: [file("scripts/tests/unit/a.test.ts", [test("ok", "passed")], { message: "Error: afterAll failed" })],
    });
    expect(results.map((r) => r.status)).toEqual(["pass", "crash"]);
  });
});

describe("telling new tests from older ones, by main's own list", () => {
  const path = "scripts/tests/unit/posts/likes.test.ts";
  const newOnes = (titles: string[], onMain: string[]) => {
    const listed = onMain.map((title) => ({ name: `likes > ${title}`, file: join(PROJECT_DIR, path) }));
    const report = { testResults: [file(path, titles.map((title) => test(title, "passed")))] };
    // Main's text has none of the titles as they run, as with it.each.
    return classifyVitest(report, () => 'it.each(rows)("refuses %s", …)', countTests(listed, PROJECT_DIR))
      .filter((r) => r.isNew)
      .map((r) => r.test);
  };

  it("knows an older test whose title is generated or has quotes", () => {
    expect(newOnes(["refuses a", 'says "hello"'], ["refuses a", 'says "hello"'])).toEqual([]);
  });

  it("calls a row added to an it.each new", () => {
    expect(newOnes(["refuses a", "refuses b"], ["refuses a"])).toEqual(["likes > refuses b"]);
  });

  it("calls a test new when only another group on main has its title", () => {
    const listed = [{ name: "comments > counts one", file: join(PROJECT_DIR, path) }];
    const report = { testResults: [file(path, [test("counts one", "passed")])] };
    expect(classifyVitest(report, () => 'it("counts one")', countTests(listed, PROJECT_DIR))[0].isNew).toBe(true);
  });

  it("calls every test of a name new when there are more of them than on main", () => {
    expect(newOnes(["refuses it", "refuses it"], ["refuses it"])).toHaveLength(2);
    expect(newOnes(["refuses it", "refuses it"], ["refuses it", "refuses it"])).toEqual([]);
  });
});

describe("listing the tests main has", () => {
  const withRepo = (use: (dir: string, write: (path: string, text: string) => void) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "radia-red-check-test-"));
    const write = (path: string, text: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const git = (...args: string[]) => {
      const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
      if (result.status !== 0) throw new Error(result.stderr);
    };
    const packages = join(dir, "node_modules");
    try {
      write(".gitignore", "node_modules\n");
      write("package.json", '{ "type": "module" }');
      write("scripts/lib/vitest.mjs", readVitestStarter());
      write("rows.ts", 'export const rows = ["a", "b"];');
      write("a.test.ts", 'import { expect, it } from "vitest";\nimport { rows } from "./rows";\nit.each(rows)("refuses %s", () => expect(1).toBe(1));\nit("says \\"hello\\"", () => {});\n');
      write("broken.test.ts", 'import "./missing";\n');
      git("init", "-q", "-b", "main");
      git("add", ".");
      git("commit", "-q", "-m", "main");
      symlinkSync(join(PROJECT_DIR, "node_modules"), packages, "junction");
      use(dir, write);
    } finally {
      if (existsSync(packages)) unlinkSync(packages);
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const readVitestStarter = () => readFileSync(join(PROJECT_DIR, "scripts/lib/vitest.mjs"), "utf8");

  it("lists them as they run, from main's copy of the file and its helpers, and leaves the packages alone", () => {
    withRepo((dir, write) => {
      // The branch adds a row through a helper: main's list mustn't have it.
      write("rows.ts", 'export const rows = ["a", "b", "c"];');
      const { tests, problem } = testsAt({ projectDir: dir, ref: "main", files: ["a.test.ts"] });
      expect(problem).toBeUndefined();
      expect([...(tests?.get("a.test.ts") ?? [])]).toEqual([["refuses a", 1], ["refuses b", 1], ['says "hello"', 1]]);
      expect(existsSync(join(PROJECT_DIR, "node_modules/vitest/package.json"))).toBe(true);
    });
  }, 60_000);

  it("says why when main's file doesn't load", () => {
    withRepo((dir) => {
      const { tests, problem } = testsAt({ projectDir: dir, ref: "main", files: ["broken.test.ts"] });
      expect(tests).toBeNull();
      expect(problem).toMatch(/missing/);
    });
  }, 60_000);

  it("has nothing to list when every file is new", () => {
    expect(testsAt({ projectDir: PROJECT_DIR, ref: "main", files: [] })).toEqual({ tests: new Map() });
  });
});

describe("classifying an older .mjs script", () => {
  it("passes on exit 0, fails on an assertion with FAIL lines, and crashes without them", () => {
    expect(classifyScript("s.mjs", 0, "PASS  a\nPASS  b", false).status).toBe("pass");
    const failed = classifyScript("s.mjs", 1, "PASS  a\n  FAIL  stranger can't read the pick\n", true);
    expect(failed).toMatchObject({ status: "assertion", isNew: true, detail: "FAIL  stranger can't read the pick" });
    expect(classifyScript("s.mjs", 1, "file:///x.mjs:3\nSyntaxError: Unexpected token", true).status).toBe("crash");
  });
});

describe("judging the results", () => {
  const r = (status: string, isNew = true) => ({ path: "p.test.ts", test: "t", status, isNew, detail: "d" });

  it("feature mode: every new test must fail on an assertion", () => {
    expect(judge([r("assertion"), r("assertion")], "fail")).toEqual([]);
    expect(judge([r("pass")], "fail")).toHaveLength(1);
    expect(judge([r("skipped")], "fail")).toHaveLength(1);
    expect(judge([r("wrong-error")], "fail")[0]).toMatch(/wrong reason/);
    expect(judge([r("crash")], "fail")[0]).toMatch(/wrong reason/);
  });

  it("feature mode: tests already on main may pass or fail on an assertion, but not crash", () => {
    expect(judge([r("pass", false), r("assertion", false), r("assertion")], "fail")).toEqual([]);
    expect(judge([r("wrong-error", false)], "fail")).toHaveLength(1);
  });

  it("refactor mode: everything must pass", () => {
    expect(judge([r("pass"), r("pass", false)], "pass")).toEqual([]);
    expect(judge([r("pass"), r("assertion", false)], "pass")).toHaveLength(1);
  });

  it("complains when no tests ran at all", () => {
    expect(judge([], "fail")).toEqual(["No tests ran: check the file paths."]);
  });
});
