// Which tests does main have? The red check needs to know, to tell a new test
// from an older one. Searching main's source for a title isn't enough: a
// title from it.each, a template or escaped quotes isn't written there as it
// runs. So this asks Vitest which tests main's own files have, in a temporary
// copy of main that shares this folder's packages.
//
// It's a run whose name filter matches nothing: no test runs, but the report
// has them all. (`vitest list` leaves out skipped tests.)
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

// A test's full name, from Vitest's JSON report.
export const fullName = (test) => [...(test.ancestorTitles ?? []), test.title].join(" > ");

// How many tests of each full name each file has, from Vitest's JSON report.
// Files that didn't load are in `problems` instead, with why.
/**
 * @param {{ testResults?: any[] }} report
 * @param {string} root
 * @returns {{ tests: Map<string, Map<string, number>>, problems: Map<string, string> }}
 */
export function countTests(report, root) {
  const tests = new Map();
  const problems = new Map();
  for (const file of report.testResults ?? []) {
    const path = relative(root, file.name).replaceAll("\\", "/");
    if (!file.assertionResults?.length && file.status === "failed") {
      problems.set(path, (file.message ?? "").trim().split(/\r?\n/)[0] || "it didn't load");
      continue;
    }
    const names = new Map();
    for (const test of file.assertionResults ?? []) names.set(fullName(test), (names.get(fullName(test)) ?? 0) + 1);
    tests.set(path, names);
  }
  return { tests, problems };
}

// The tests `files` have at `ref`. Each file is either in `tests`, or in
// `problems` if its tests can't be listed.
/**
 * @param {{ projectDir: string, ref: string, files: string[] }} options
 * @returns {{ tests: Map<string, Map<string, number>>, problems: Map<string, string> }}
 */
export function testsAt({ projectDir, ref, files }) {
  if (!files.length) return { tests: new Map(), problems: new Map() };
  const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "radia-main-tests-")));
  const copy = join(temp, "main");
  const packages = join(copy, "node_modules");
  let linked = false;
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { cwd: projectDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
    if (result.status !== 0) throw new Error(result.error?.message ?? (result.stderr?.trim().split(/\r?\n/)[0] || `${command} failed`));
  };
  try {
    mkdirSync(copy);
    // Copied out through an index of its own, so the real one isn't touched.
    const env = { ...process.env, GIT_INDEX_FILE: join(temp, "index") };
    run("git", ["read-tree", ref], { env });
    run("git", ["checkout-index", "--all", `--prefix=${copy.replaceAll("\\", "/")}/`], { env });
    symlinkSync(realpathSync(join(projectDir, "node_modules")), packages, "junction");
    linked = true;
    const output = join(temp, "tests.json");
    // It exits 1 if a file doesn't load, which its report says.
    const matchesNothing = "$^";
    spawnSync(
      process.execPath,
      ["scripts/lib/vitest.mjs", "run", "--testNamePattern", matchesNothing, "--reporter=json", `--outputFile=${output}`, ...files],
      { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    const { tests, problems } = countTests(JSON.parse(readFileSync(output, "utf8")), copy);
    for (const file of files) if (!tests.has(file) && !problems.has(file)) problems.set(file, "Vitest didn't report it");
    return { tests, problems };
  } catch (error) {
    return { tests: new Map(), problems: new Map(files.map((file) => [file, error.message])) };
  } finally {
    // The link goes first, so that clearing the folder can't reach the real
    // packages. If it won't go, the folder is left behind.
    try {
      if (linked) unlinkSync(packages);
      rmSync(temp, { recursive: true, force: true });
    } catch {}
  }
}
