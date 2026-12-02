// The red check (scripts/gate/red-check.mjs): telling a test that fails on
// an assertion from one that crashes, so /feature can prove its new tests
// fail for the right reason before any code exists.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyScript, classifyVitest, judge } from "../../../gate/red-check.mjs";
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
