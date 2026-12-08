// Have this branch's locked tests stayed exactly as they were approved?
//
//   npm run lock-check                               against origin/main
//   npm run lock-check -- --hashes review.md         also compare with the test-reviewer's hashes
//   npm run lock-check -- --pr-body-env PR_BODY      the same, reading them from a pull request's text (CI)
//
// A /feature or /refactor commits its approved tests on their own, in a
// commit whose subject starts "test(lock):". On this branch:
//   - every file in any lock commit stays locked, at the version in the
//     newest lock commit that contains it (a re-lock needs a new review),
//     except for changes that came from main: a merge of main may bring in
//     main's own changes to a locked test, as long as the merge's result for
//     that file is exactly Git's automatic merge (a hand-resolved conflict,
//     or an edit slipped into the merge, still needs a re-lock, and a merge
//     that moves or deletes a locked test fails). A merge that keeps the
//     locked version unchanged passes, as before, even if it drops main's
//     change: the re-lock that follows it must bring that change back;
//   - after the first lock, the check machinery (protected.mjs) and the test
//     scripts in package.json must not change, unless the change came from
//     main (by merging it in);
//   - a lock commit may contain only files under scripts/tests/.
// Uncommitted changes count too. With hashes, every locked file must match
// the version the test-reviewer approved (Git blob IDs, as `git hash-object`
// prints them), which catches a lock commit rewritten after review. A branch
// with no lock commit passes.
//
// It works on the repository in the current folder, so CI can run main's
// copy of this script against a pull request (a branch can't weaken the
// checker that checks it).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CHECK_MACHINERY, CHECK_SCRIPTS, LOCK_PREFIX, matchesAny, TEST_ROOT } from "./protected.mjs";

// The lock commits in `commits` ({ sha, subject }, newest first).
/** @template {{ sha: string, subject: string }} T @param {T[]} commits @returns {T[]} */
export function findLocks(commits) {
  return commits.filter((c) => c.subject.startsWith(LOCK_PREFIX));
}

// Each locked file → the sha of the newest lock commit that contains it.
// `locks` is newest first, each { sha, files }.
/** @param {{ sha: string, files: string[] }[]} locks @returns {Map<string, string>} */
export function lockedVersions(locks) {
  const versions = new Map();
  for (const lock of locks) {
    for (const file of lock.files) if (file.startsWith(TEST_ROOT) && !versions.has(file)) versions.set(file, lock.sha);
  }
  return versions;
}

// Did this branch change something, rather than receive it from main?
// Each value is a blob ID, a script's text, or null when it doesn't exist.
export function changedOnBranch({ atLock, atBase, now }) {
  return now !== atLock && now !== atBase;
}

// The approved hashes in a <!-- tdd-lock … --> block: Map(path → blob ID),
// or null if there's no block.
export function parseHashBlock(text) {
  const block = /<!--\s*tdd-lock\s*\r?\n([\s\S]*?)-->/.exec(text ?? "");
  if (!block) return null;
  const hashes = new Map();
  for (const line of block[1].split(/\r?\n/)) {
    const match = /^\s*([0-9a-f]{40})\s+(\S.*?)\s*$/.exec(line);
    if (match) hashes.set(match[2], match[1]);
  }
  return hashes;
}

// Everything wrong, given what Git says. All paths are repo-relative.
export function lockProblems({
  locks,
  deletedLockedFiles = [],
  changedLockedFiles,
  changedMachinery,
  changedScripts,
  approvedHashes,
  lockedBlobs,
}) {
  const problems = [];
  for (const lock of locks) {
    for (const file of lock.files.filter((f) => !f.startsWith(TEST_ROOT))) {
      problems.push(`Lock commit ${lock.sha.slice(0, 7)} changes ${file}, but a lock commit may only contain tests (${TEST_ROOT}).`);
    }
  }
  for (const { file, sha } of deletedLockedFiles) {
    problems.push(`Lock commit ${sha.slice(0, 7)} deletes ${file}, a locked test. Locked tests can't be removed by a re-lock.`);
  }
  for (const file of changedLockedFiles) {
    problems.push(`${file} is a locked test, but it has changed since it was locked.`);
  }
  for (const file of changedMachinery) {
    problems.push(`${file} runs the checks, so it mustn't change on this branch after the tests are locked.`);
  }
  for (const name of changedScripts) {
    problems.push(`package.json's "${name}" script has changed since the tests were locked.`);
  }
  if (approvedHashes) {
    for (const [file, blob] of lockedBlobs) {
      const approved = approvedHashes.get(file);
      if (!approved) problems.push(`${file} is locked, but the test-reviewer didn't approve it (it's missing from the tdd-lock hashes).`);
      else if (approved !== blob) problems.push(`${file} isn't the version the test-reviewer approved.`);
    }
    for (const file of approvedHashes.keys()) {
      if (!lockedBlobs.has(file)) problems.push(`${file} was approved by the test-reviewer, but it isn't in any lock commit.`);
    }
  }
  return problems;
}

const cwd = process.cwd();
function git(...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, out: (result.stdout ?? "").trim() };
}
const lines = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const blobAt = (ref, path) => {
  const { ok, out } = git("rev-parse", "--verify", "--quiet", `${ref}:${path}`);
  return ok ? out : null;
};
// The working tree's version (so uncommitted edits count), as a blob ID.
const blobNow = (path) => (existsSync(`${cwd}/${path}`) ? git("hash-object", "--", path).out : null);
const scriptsAt = (ref) => {
  const { ok, out } = git("show", `${ref}:package.json`);
  return ok ? JSON.parse(out).scripts ?? {} : {};
};

// The branch's own commits after `since` (first parent only), oldest first,
// each with its parents and the files it changed compared with its first
// parent (a move shows as a deletion and an addition). One `git log`, so the
// check stays quick however long the branch is.
function commitsSince(since) {
  const { ok, out } = git(
    "-c", "core.quotePath=false", "log", "--first-parent", "--diff-merges=first-parent", "--no-renames",
    "--name-only", "--format=@@ %H %P", `${since}..HEAD`,
  );
  if (!ok) throw new Error(`couldn't read the branch's commits since ${since.slice(0, 7)}.`);
  const commits = [];
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith("@@ ")) {
      const [sha, ...parents] = line.slice(3).trim().split(/\s+/);
      commits.push({ sha, parents, files: new Set() });
    } else if (line.trim() && commits.length) {
      commits[commits.length - 1].files.add(line.trim());
    }
  }
  return commits.reverse();
}

// The tree Git's automatic merge of two commits gives, or null if Git
// couldn't merge at all. Exit 0 is a clean merge and 1 a merge with
// conflicts; either way the first line is the merged tree, where a
// conflicted file keeps its conflict markers (so it never matches a hand
// resolution).
function mergedTree(ours, theirs) {
  const tree = git("merge-tree", "--write-tree", "--no-messages", ours, theirs).out.split(/\r?\n/)[0];
  return /^[0-9a-f]{40,64}$/.test(tree) ? tree : null;
}

// Locked tests this branch has changed since they were locked. Each of the
// branch's own commits after a file's lock must leave it alone, or be a
// merge of a commit from main whose result for the file is exactly Git's
// automatic merge and still has the file (a locked test that main moves or
// deletes needs a person to decide). Uncommitted edits count too.
function changedLockedTests(versions, firstLock, base) {
  const commits = commitsSince(firstLock);
  const position = new Map(commits.map((commit, index) => [commit.sha, index]));
  const merges = new Map();
  const mergeOf = (commit) => {
    if (!merges.has(commit.sha)) {
      const [ours, theirs] = commit.parents;
      const fromMain = commit.parents.length === 2 && git("merge-base", "--is-ancestor", theirs, base).ok;
      merges.set(commit.sha, fromMain ? mergedTree(ours, theirs) : null);
    }
    return merges.get(commit.sha);
  };
  const changed = [];
  for (const [path, lockSha] of versions) {
    // `commits` starts after the first lock; a later lock is in it.
    const lockAt = lockSha === firstLock ? -1 : position.get(lockSha);
    if (lockAt === undefined) throw new Error(`lock commit ${lockSha.slice(0, 7)} isn't on this branch's first-parent history.`);
    const after = commits.slice(lockAt + 1).filter((commit) => commit.files.has(path));
    const fromBranch = after.some((commit) => {
      const tree = mergeOf(commit);
      const blob = blobAt(commit.sha, path);
      return !tree || blob === null || blob !== blobAt(tree, path);
    });
    if (fromBranch || blobNow(path) !== blobAt("HEAD", path)) changed.push(path);
  }
  return changed;
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const base = option("--base") ?? (git("rev-parse", "--verify", "--quiet", "origin/main").ok ? "origin/main" : "main");

  // All of the branch's commits, merges included (first parent only, so
  // main's own commits don't count as the branch's).
  const commits = lines(git("log", "--first-parent", "--format=%H%x09%s", `${base}..HEAD`).out).map((line) => {
    const [sha, ...subject] = line.split("\t");
    return { sha, subject: subject.join("\t") };
  });
  const locks = findLocks(commits).map((c) => ({
    ...c,
    files: lines(git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", c.sha).out),
  }));
  if (!locks.length) {
    console.log(`Lock check: no locked tests on this branch (no "${LOCK_PREFIX}" commit since ${base}).`);
    return;
  }
  const firstLock = locks[locks.length - 1].sha;
  const versions = lockedVersions(locks);

  // A re-lock that deletes a locked test pins it to "missing", so report it.
  const deletedLockedFiles = [...versions].filter(([file, sha]) => blobAt(sha, file) === null).map(([file, sha]) => ({ file, sha }));
  let changedLockedFiles;
  try {
    changedLockedFiles = changedLockedTests(versions, firstLock, base);
  } catch (error) {
    console.log(`Lock check: FAILED\n  - ${error.message}`);
    process.exitCode = 1;
    return;
  }

  // Machinery that differs now from both the first lock and main.
  const candidates = new Set([...lines(git("diff", "--name-only", firstLock).out)].filter((f) => matchesAny(f, CHECK_MACHINERY)));
  const changedMachinery = [...candidates].filter((file) =>
    changedOnBranch({ atLock: blobAt(firstLock, file), atBase: blobAt(base, file), now: blobNow(file) }),
  );
  const [atLock, atBase] = [scriptsAt(firstLock), scriptsAt(base)];
  const now = existsSync(`${cwd}/package.json`) ? JSON.parse(readFileSync(`${cwd}/package.json`, "utf8")).scripts ?? {} : {};
  const changedScripts = CHECK_SCRIPTS.filter((name) =>
    changedOnBranch({ atLock: atLock[name] ?? null, atBase: atBase[name] ?? null, now: now[name] ?? null }),
  );

  let approvedHashes = null;
  const hashFile = option("--hashes");
  const bodyEnv = option("--pr-body-env");
  if (hashFile || bodyEnv) {
    const text = hashFile ? readFileSync(hashFile, "utf8") : process.env[bodyEnv] ?? "";
    approvedHashes = parseHashBlock(text);
    if (!approvedHashes) {
      console.log(`Lock check: FAILED\n  - Tests are locked on this branch, but there's no <!-- tdd-lock --> block of approved hashes ${hashFile ? `in ${hashFile}` : "in the pull request's description"}.`);
      process.exitCode = 1;
      return;
    }
  }
  const lockedBlobs = new Map([...versions].map(([file, sha]) => [file, blobAt(sha, file)]));

  const problems = lockProblems({ locks, deletedLockedFiles, changedLockedFiles, changedMachinery, changedScripts, approvedHashes, lockedBlobs });
  const summary = `${versions.size} test file(s) locked in ${locks.length} lock commit(s), newest ${locks[0].sha.slice(0, 7)} "${locks[0].subject}"`;
  if (problems.length) {
    console.log(`Lock check: FAILED (${summary})`);
    for (const p of problems) console.log(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`Lock check: passed (${summary}${approvedHashes ? ", matching the approved hashes" : ""}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
