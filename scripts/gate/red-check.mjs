// Do the given tests fail (or pass) for the right reason?
//
//   npm run red-check -- --expect fail <test files…>   /feature, before the code exists
//   npm run red-check -- --expect pass <test files…>   /refactor, before and after
//
// Each test is classified as:
//   pass         it passed
//   assertion    it failed on an expect(): the right reason for a new test
//   wrong-error  it failed on some other error (TypeError, a throw…)
//   crash        its file didn't load (a missing module, a syntax error)
//   skipped      it was skipped or marked todo
//
// With --expect fail, every NEW test (one not on main) must be "assertion",
// and tests that were already on main must pass or fail on an assertion.
// They're told apart by their full names, as Vitest lists them for main's own
// copy of the file (main-tests.mjs), so a row added to an it.each is new. An
// older .mjs script that has changed since main counts as new: its new cases
// must print at least one FAIL line.
// With --expect pass, everything must pass. Vitest files (*.test.ts) are
// read from Vitest's JSON report; the older .mjs scripts (logic and database
// rules) are judged by their PASS/FAIL lines and exit code.
//
// The database rules run on the local test database, as in npm run test:db
// (add --shared for the shared test project). The test server runs them
// first, as a check of their own, and gives their result in RADIA_DB_RESULT.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fullName, testsAt } from "./main-tests.mjs";
import { PROJECT_DIR } from "./npm.mjs";

const toRepoPath = (path) => relative(PROJECT_DIR, path).replaceAll("\\", "/");

// The failures of one Vitest JSON report. `mainSourceOf(path)` returns the
// file's text on main, or null if the file is new. `mainTests` has the tests
// of main's files (main-tests.mjs). For a file it doesn't have, a test is old
// if its title is somewhere in main's text.
/**
 * @param {(path: string) => string | null} [mainSourceOf]
 * @param {Map<string, Map<string, number>>} [mainTests]
 */
export function classifyVitest(report, mainSourceOf = () => null, mainTests = new Map()) {
  const results = [];
  for (const file of report.testResults ?? []) {
    const path = toRepoPath(file.name);
    const mainSource = mainSourceOf(path);
    if (!file.assertionResults?.length) {
      // Vitest gives a file-level message when the file itself didn't load.
      results.push({
        path,
        test: "(the whole file)",
        status: file.status === "passed" ? "skipped" : "crash",
        isNew: mainSource === null,
        detail: firstLine(file.message),
      });
      continue;
    }
    const onMain = mainTests.get(path);
    const added = onMain ? addedTests(file.assertionResults, onMain) : null;
    for (const test of file.assertionResults) {
      results.push({
        path,
        test: fullName(test),
        status: testStatus(test),
        isNew: mainSource === null || (added ? added.has(test) : !mainSource.includes(test.title)),
        detail: firstLine(test.failureMessages?.[0]),
      });
    }
    if (file.status === "failed" && file.message) {
      // A file can load, run its tests, then fail in a hook (afterAll, …).
      results.push({ path, test: "(file hooks)", status: "crash", isNew: mainSource === null, detail: firstLine(file.message) });
    }
  }
  return results;
}

// The tests a file has beyond main's. When several share a name, there's no
// telling which was added, so those failing on an assertion are taken to be
// the new ones, then the last ones: a problem is only raised if more of them
// pass than main has.
function addedTests(tests, onMain) {
  const byName = new Map();
  for (const test of tests) byName.set(fullName(test), [...(byName.get(fullName(test)) ?? []), test]);
  const added = new Set();
  for (const [name, same] of byName) {
    const fails = (test) => testStatus(test) === "assertion";
    const likeliestFirst = [...same.filter(fails), ...same.filter((test) => !fails(test)).reverse()];
    for (const test of likeliestFirst.slice(0, Math.max(0, same.length - (onMain.get(name) ?? 0)))) added.add(test);
  }
  return added;
}

function testStatus(test) {
  if (test.status === "passed") return "pass";
  if (test.status !== "failed") return "skipped";
  return /^AssertionError\b/.test(test.failureMessages?.[0] ?? "") ? "assertion" : "wrong-error";
}

const firstLine = (text) => (text ?? "").trim().split(/\r?\n/)[0].slice(0, 200);

// One of the older .mjs scripts, judged as a whole from how it ended.
export function classifyScript(path, code, output, isNew) {
  const lines = output.split(/\r?\n/);
  const failLines = lines.filter((line) => /^\s*FAIL\b/.test(line));
  const status = code === 0 ? "pass" : failLines.length ? "assertion" : "crash";
  const detail = status === "assertion" ? failLines[0].trim() : status === "crash" ? firstLine(lines.find((l) => /Error/.test(l))) : "";
  return { path, test: "(whole script)", status, isNew, detail: detail.slice(0, 200) };
}

// The problems with a set of results, given what was expected.
export function judge(results, expect) {
  const problems = [];
  if (!results.length) problems.push("No tests ran: check the file paths.");
  for (const r of results) {
    const where = `${r.path} › ${r.test}`;
    if (expect === "pass") {
      if (r.status !== "pass") problems.push(`${where}: expected to pass, but ${r.status}${r.detail ? ` (${r.detail})` : ""}`);
    } else if (r.status === "crash" || r.status === "wrong-error") {
      problems.push(`${where}: fails for the wrong reason, ${r.status} (${r.detail})`);
    } else if (r.isNew && r.status !== "assertion") {
      problems.push(`${where}: a new test should fail on an assertion before the code exists, but it ${r.status === "pass" ? "passes" : "was skipped"}`);
    }
  }
  return problems;
}

function gitShow(ref, path) {
  const result = spawnSync("git", ["show", `${ref}:${path}`], { cwd: PROJECT_DIR, encoding: "utf8" });
  return result.status === 0 ? result.stdout : null;
}

function mainRef() {
  const ok = (ref) => spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: PROJECT_DIR }).status === 0;
  return ok("origin/main") ? "origin/main" : "main";
}

function runVitest(files) {
  const dir = mkdtempSync(join(tmpdir(), "radia-red-check-"));
  const outputFile = join(dir, "report.json");
  try {
    spawnSync(
      process.execPath,
      ["scripts/lib/vitest.mjs", "run", "--reporter=json", `--outputFile=${outputFile}`, ...files],
      { cwd: PROJECT_DIR, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    return JSON.parse(readFileSync(outputFile, "utf8"));
  } catch (error) {
    return { testResults: files.map((f) => ({ name: join(PROJECT_DIR, f), status: "failed", message: `Vitest gave no report: ${error.message}`, assertionResults: [] })) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const DATABASE_RULES = "scripts/tests/database/rules.mjs";
const NOT_RUN = 75; // scripts/local-db/test-db.mjs: this computer couldn't run it

// What the test server's own run of the database rules gave, if it made one.
// If its log has gone, this stops rather than run them again, perhaps on
// another database than the one asked for.
/** @param {string | undefined} value */
export function recordedRun(value) {
  if (!value) return null;
  const { passed, log } = JSON.parse(value);
  if (!existsSync(log)) return { code: NOT_RUN, output: "Not run: the recorded database run's log has gone. Ask for a fresh run." };
  return { code: passed ? 0 : 1, output: readFileSync(log, "utf8") };
}

function runScript(file, shared) {
  const isDatabase = file === DATABASE_RULES;
  const recorded = isDatabase ? recordedRun(process.env.RADIA_DB_RESULT) : null;
  if (recorded) return recorded;
  const script = isDatabase ? ["scripts/local-db/test-db.mjs", ...(shared ? ["--shared"] : [])] : [file];
  const result = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ...script], {
    cwd: PROJECT_DIR,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

async function main() {
  const args = process.argv.slice(2);
  const expectIndex = args.indexOf("--expect");
  const expect = args[expectIndex + 1];
  const files = args.filter((arg, i) => !arg.startsWith("--") && i !== expectIndex + 1).map((f) => toRepoPath(resolve(PROJECT_DIR, f)))
    .map((f) => (f.toLowerCase() === DATABASE_RULES ? DATABASE_RULES : f));
  if (expectIndex === -1 || !["fail", "pass"].includes(expect) || !files.length) {
    console.error("Usage: npm run red-check -- --expect fail|pass <test files…>");
    process.exit(2);
  }

  const ref = mainRef();
  const mainSourceOf = (path) => gitShow(ref, path);
  const vitestFiles = files.filter((f) => /\.test\.ts$/.test(f));
  const scriptFiles = files.filter((f) => /\.mjs$/.test(f));
  const main = testsAt({ projectDir: PROJECT_DIR, ref, files: vitestFiles.filter((f) => mainSourceOf(f) !== null) });
  for (const [file, why] of main.problems) console.log(`Titles only: ${file} (couldn't list main's tests: ${why})`);
  const results = vitestFiles.length ? classifyVitest(runVitest(vitestFiles), mainSourceOf, main.tests) : [];
  for (const file of scriptFiles) {
    const { code, output } = runScript(file, args.includes("--shared"));
    if (code === NOT_RUN && file === DATABASE_RULES) {
      console.error(output.trim());
      process.exit(NOT_RUN);
    }
    const changed = spawnSync("git", ["diff", "--quiet", ref, "--", file], { cwd: PROJECT_DIR }).status !== 0;
    results.push(classifyScript(file, code, output, mainSourceOf(file) === null || changed));
  }

  for (const r of results) {
    console.log(`${r.status.padEnd(11)} ${r.isNew ? "new " : "old "} ${r.path} › ${r.test}`);
  }
  const problems = judge(results, expect);
  if (problems.length) {
    console.log(`\nRed check: FAILED (expected every test to ${expect === "fail" ? "fail on an assertion" : "pass"})`);
    for (const p of problems) console.log(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`\nRed check: passed (${results.length} result(s), all ${expect === "fail" ? "failing for the right reason" : "passing"})`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
