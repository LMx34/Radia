// Keeps track of a /feature or /refactor run, in .claude/tdd/<slug>/state.json
// (which Git ignores). The skills call it; the test-lock hook reads it.
//
//   node scripts/tdd/state.mjs start feature|refactor <slug>
//   node scripts/tdd/state.mjs reject tests|code     count a rejection (exits 3 at the third)
//   node scripts/tdd/state.mjs lock                  after the "test(lock):" commit (HEAD)
//   node scripts/tdd/state.mjs done
//   node scripts/tdd/state.mjs show
//   node scripts/tdd/state.mjs hashes <files…>       the approved-hashes block for a review
//
// There's deliberately no "unlock". To unlock, a person deletes the
// .claude/tdd/<slug>/ folder.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOCK_PREFIX, TEST_ROOT } from "../gate/protected.mjs";

export const MAX_REJECTIONS = 3;
const DEFAULT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const stateDir = (projectDir) => join(projectDir, ".claude", "tdd");

function git(projectDir, ...args) {
  const result = spawnSync("git", args, { cwd: projectDir, encoding: "utf8" });
  return { ok: result.status === 0, out: (result.stdout ?? "").trim() };
}

// The checked-out branch, read straight from .git/HEAD when possible (the
// hook runs on every tool call, so it should be quick).
export function currentBranch(projectDir = DEFAULT_DIR) {
  try {
    const head = readFileSync(join(projectDir, ".git", "HEAD"), "utf8").trim();
    const match = /^ref: refs\/heads\/(.+)$/.exec(head);
    return match ? match[1] : null;
  } catch {
    // A worktree has a .git file instead of a folder.
    const { ok, out } = git(projectDir, "rev-parse", "--abbrev-ref", "HEAD");
    return ok && out !== "HEAD" ? out : null;
  }
}

// The run for `branch` that hasn't finished, or null.
export function activeState(projectDir = DEFAULT_DIR, branch = currentBranch(projectDir)) {
  const dir = stateDir(projectDir);
  if (!branch || !existsSync(dir)) return null;
  for (const slug of readdirSync(dir)) {
    const file = join(dir, slug, "state.json");
    if (!existsSync(file)) continue;
    const state = JSON.parse(readFileSync(file, "utf8"));
    if (state.branch === branch && state.phase !== "done") return state;
  }
  return null;
}

function save(projectDir, state) {
  const dir = join(stateDir(projectDir), state.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`);
}

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function main() {
  const projectDir = DEFAULT_DIR;
  const [command, ...rest] = process.argv.slice(2);
  const branch = currentBranch(projectDir);
  const state = activeState(projectDir, branch);
  const need = () => state ?? fail(`No /feature or /refactor run is active on ${branch ?? "this branch"}.`);

  switch (command) {
    case "start": {
      const [mode, slug] = rest;
      if (!["feature", "refactor"].includes(mode) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? "")) {
        fail("Usage: state.mjs start feature|refactor <slug> (lower case, digits and dashes)");
      }
      if (state) fail(`A ${state.mode} run ("${state.slug}") is already active on ${branch}.`);
      save(projectDir, { slug, mode, branch, phase: "tests", rejections: { tests: 0, code: 0 }, startedAt: new Date().toISOString() });
      console.log(`Started a ${mode} run "${slug}" on ${branch}. Its files go in .claude/tdd/${slug}/.`);
      break;
    }
    case "reject": {
      const [kind] = rest;
      if (!["tests", "code"].includes(kind)) fail("Usage: state.mjs reject tests|code");
      const s = need();
      s.rejections[kind] += 1;
      save(projectDir, s);
      const count = s.rejections[kind];
      console.log(`${kind === "tests" ? "Test" : "Code"} review rejections: ${count} of ${MAX_REJECTIONS}.`);
      if (count >= MAX_REJECTIONS) fail(`That's the limit: stop and ask the user how to go on.`, 3);
      break;
    }
    case "lock": {
      const s = need();
      const subject = git(projectDir, "log", "-1", "--format=%s").out;
      if (!subject.startsWith(LOCK_PREFIX)) fail(`The last commit must be the lock commit ("${LOCK_PREFIX} …"), but it's "${subject}".`);
      const files = git(projectDir, "diff-tree", "--no-commit-id", "--name-only", "-r", "--root", "HEAD").out.split(/\r?\n/).filter(Boolean);
      const others = files.filter((f) => !f.startsWith(TEST_ROOT));
      if (others.length) fail(`A lock commit may only contain tests (${TEST_ROOT}), but it also has: ${others.join(", ")}`);
      Object.assign(s, { phase: "locked", lockCommit: git(projectDir, "rev-parse", "HEAD").out, lockedPaths: files });
      save(projectDir, s);
      console.log(`Locked ${files.length} test file(s):\n${files.map((f) => `  ${f}`).join("\n")}`);
      break;
    }
    case "done": {
      const s = need();
      s.phase = "done";
      save(projectDir, s);
      console.log(`Finished the ${s.mode} run "${s.slug}".`);
      break;
    }
    case "show":
      console.log(state ? JSON.stringify(state, null, 2) : `No run is active on ${branch ?? "this branch"}.`);
      break;
    case "hashes": {
      if (!rest.length) fail("Usage: state.mjs hashes <test files…>");
      const lines = rest.map((file) => {
        const path = file.replaceAll("\\", "/");
        const { ok, out } = git(projectDir, "hash-object", "--", path);
        if (!ok) fail(`Couldn't read ${path}.`);
        return `${out}  ${path}`;
      });
      console.log(["<!-- tdd-lock", ...lines, "-->"].join("\n"));
      break;
    }
    default:
      fail("Usage: state.mjs start|reject|lock|done|show|hashes (see the top of scripts/tdd/state.mjs)");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
