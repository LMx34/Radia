// Which tests does main have? The red check needs to know, to tell a new test
// from an older one. Searching main's source for a title isn't enough: a
// title from it.each, a template or escaped quotes isn't written there as it
// runs. So this asks Vitest to list the tests of main's own files, in a
// temporary copy of main that shares this folder's packages.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

// How many tests of each full name ("group > title") each file has, from
// `vitest list --json`.
/**
 * @param {{ name: string, file: string }[]} listed
 * @param {string} root
 * @returns {Map<string, Map<string, number>>}
 */
export function countTests(listed, root) {
  const files = new Map();
  for (const { name, file } of listed) {
    const path = relative(root, file).replaceAll("\\", "/");
    if (!files.has(path)) files.set(path, new Map());
    const names = files.get(path);
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return files;
}

// The tests `files` have at `ref`, or null (with why) if they can't be listed.
/**
 * @param {{ projectDir: string, ref: string, files: string[] }} options
 * @returns {{ tests: Map<string, Map<string, number>> | null, problem?: string }}
 */
export function testsAt({ projectDir, ref, files }) {
  if (!files.length) return { tests: new Map() };
  const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "radia-main-tests-")));
  const copy = join(temp, "main");
  const packages = join(copy, "node_modules");
  let linked = false;
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { cwd: projectDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
    if (result.status === 0) return;
    const said = `${result.stderr ?? ""}\n${result.stdout ?? ""}`.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    throw new Error(result.error?.message ?? said.find((line) => /error/i.test(line)) ?? said[0] ?? `${command} failed`);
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
    run(process.execPath, ["scripts/lib/vitest.mjs", "list", `--json=${output}`, ...files], { cwd: copy });
    return { tests: countTests(JSON.parse(readFileSync(output, "utf8")), copy) };
  } catch (error) {
    return { tests: null, problem: error.message };
  } finally {
    // The link goes first, so that clearing the folder can't reach the real
    // packages. If it won't go, the folder is left behind.
    try {
      if (linked) unlinkSync(packages);
      rmSync(temp, { recursive: true, force: true });
    } catch {}
  }
}
