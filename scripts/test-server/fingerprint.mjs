// The fingerprint of some code: a Git tree hash of every file Git would
// commit (tracked files plus untracked ones that aren't ignored), as they
// are on disk. The same code always gives the same fingerprint, whoever
// asks and however they got there, so a result recorded for it can be
// handed back instead of running the check again.
//
// Three ways to name the code:
//   - a working tree (the main checkout, or a `git worktree`), as it is now;
//   - a commit;
//   - a base commit plus a diff (what an agent says it wants tested).
// None of them touch the working tree or the real index: a throwaway index
// file is used instead. The blobs and trees Git writes on the way are
// ordinary unreachable objects, which `git gc` tidies up after two weeks.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

// Files outside Git that still change what the checks do. Only a hash of
// their contents goes into the key: they're never stored or printed.
const ENV_FILES = [".env.development.local", ".env.local"];

export function git(dir, args, { env, input, allowFail = false } = {}) {
  const result = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    env: env ? { ...process.env, ...env } : process.env,
    input,
  });
  if (result.status !== 0 && !allowFail) {
    throw new Error(`git ${args[0]} failed: ${(result.stderr || result.error?.message || "").trim().split(/\r?\n/)[0]}`);
  }
  return result.status === 0 ? result.stdout.trim() : null;
}

function withTempIndex(dir, seedFromRealIndex, work) {
  const folder = mkdtempSync(join(tmpdir(), "radia-test-server-"));
  const indexFile = join(folder, "index");
  try {
    if (seedFromRealIndex) {
      // Starting from the real index lets Git skip re-reading unchanged files.
      const real = resolve(dir, git(dir, ["rev-parse", "--git-path", "index"]));
      if (existsSync(real)) copyFileSync(real, indexFile);
    }
    return work({ GIT_INDEX_FILE: indexFile });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// The tree hash of a working tree as it is on disk now.
export function workingTreeTree(dir) {
  return withTempIndex(dir, true, (env) => {
    git(dir, ["add", "--all", "--", ":/"], { env });
    return git(dir, ["write-tree"], { env });
  });
}

// The tree hash of a commit (or anything that names one).
export function commitTree(dir, ref) {
  return git(dir, ["rev-parse", "--verify", `${ref}^{tree}`]);
}

// The tree hash of `base` with `diff` applied. Throws if it doesn't apply.
export function diffTree(dir, base, diff) {
  const text = diff.endsWith("\n") ? diff : `${diff}\n`;
  return withTempIndex(dir, false, (env) => {
    git(dir, ["read-tree", base], { env });
    if (text.trim()) {
      const applied = spawnSync("git", ["apply", "--cached", "--whitespace=nowarn", "-"], {
        cwd: dir,
        encoding: "utf8",
        input: text,
        env: { ...process.env, ...env },
      });
      if (applied.status !== 0) throw new Error(`The diff doesn't apply to ${base}: ${(applied.stderr || "").trim().split(/\r?\n/)[0]}`);
    }
    return git(dir, ["write-tree"], { env });
  });
}

// A fingerprint of only some files and folders of a tree, for a check that
// reads nothing else: the same whenever those files are the same, whatever
// the rest of the code looks like.
/** @param {string} dir @param {string} tree @param {string[]} paths */
export function partOfTree(dir, tree, paths) {
  return sha256(git(dir, ["ls-tree", "-r", "--full-tree", tree, "--", ...paths]) ?? "").slice(0, 40);
}

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// A hash of the env files' contents (never the contents themselves).
export function envHash(dir) {
  const hash = createHash("sha256");
  for (const name of ENV_FILES) {
    const path = join(dir, name);
    hash.update(`${name}\0${existsSync(path) ? sha256(readFileSync(path)) : "missing"}\0`);
  }
  return hash.digest("hex").slice(0, 16);
}

// "origin/main" if this clone has it, otherwise "main".
export function mainRef(dir) {
  return git(dir, ["rev-parse", "--verify", "--quiet", "origin/main"], { allowFail: true }) ? "origin/main" : "main";
}

// Where the code stands: its branch, commit, the commit main is at, and
// where the branch left main.
export function describePlace(dir) {
  const main = mainRef(dir);
  const head = git(dir, ["rev-parse", "HEAD"]);
  return {
    branch: git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]),
    head,
    headTree: commitTree(dir, "HEAD"),
    mainRef: main,
    main: git(dir, ["rev-parse", main], { allowFail: true }),
    mergeBase: git(dir, ["merge-base", "HEAD", main], { allowFail: true }) ?? head,
  };
}

// The diff from `base` (a commit) to `tree`, and its list of changed files.
export function diffFrom(dir, base, tree) {
  return {
    patch: git(dir, ["diff", "--binary", base, tree]) ?? "",
    files: (git(dir, ["diff", "--name-status", base, tree]) ?? "").split(/\r?\n/).filter(Boolean),
  };
}

// Files changed between two trees.
export function treesChanged(dir, from, to) {
  return (git(dir, ["diff", "--name-status", from, to], { allowFail: true }) ?? "").split(/\r?\n/).filter(Boolean);
}

// Is `path` the main checkout or one of its `git worktree`s? Returns the
// absolute folder, or throws.
export function resolveWorktree(projectDir, path) {
  if (!path) return projectDir;
  const wanted = resolve(isAbsolute(path) ? path : join(projectDir, path));
  const list = git(projectDir, ["worktree", "list", "--porcelain"]) ?? "";
  const folders = list
    .split(/\r?\n/)
    .filter((l) => l.startsWith("worktree "))
    .map((l) => resolve(l.slice("worktree ".length)));
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const found = folders.find((f) => same(f, wanted));
  if (!found) throw new Error(`${path} isn't a git worktree of this repository (see git worktree list).`);
  return found;
}

// A hash of every file in `folder` (recursively), skipping dependencies and
// nested worktrees, so a review test's helpers count as part of it.
export function folderHash(folder) {
  const hash = createHash("sha256");
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules" || name === ".git") continue;
      const path = join(dir, name);
      const info = statSync(path);
      if (info.isDirectory()) {
        if (existsSync(join(path, ".git"))) continue; // a git worktree
        walk(path);
      } else if (info.size < 5 * 1024 * 1024) {
        hash.update(`${relative(folder, path).replaceAll("\\", "/")}\0${sha256(readFileSync(path))}\0`);
      }
    }
  };
  walk(folder);
  return hash.digest("hex").slice(0, 16);
}
