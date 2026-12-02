// Have this branch's locked tests stayed exactly as they were approved?
//
//   npm run lock-check                               against origin/main
//   npm run lock-check -- --hashes review.md         also compare with the test-reviewer's hashes
//   npm run lock-check -- --pr-body-env PR_BODY      the same, reading them from a pull request's text (CI)
//
// A /feature or /refactor commits its approved tests on their own, in a
// commit whose subject starts "test(lock):". After that commit, on this
// branch:
//   - the locked test files must not change (not even uncommitted);
//   - the check machinery (protected.mjs) must not change either;
//   - the lock commit itself may contain only files under scripts/tests/.
// With hashes, every locked file must match the version the test-reviewer
// approved (Git blob IDs, as `git hash-object` prints them), which catches a
// lock commit rewritten after review. A branch with no lock commit passes.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PROJECT_DIR } from "./npm.mjs";
import { CHECK_MACHINERY, CHECK_SCRIPTS, LOCK_PREFIX, matchesAny, TEST_ROOT } from "./protected.mjs";

// The newest lock commit in `commits` ({ sha, subject }, newest first).
export function findLock(commits) {
  return commits.find((c) => c.subject.startsWith(LOCK_PREFIX)) ?? null;
}

// The approved hashes in a <!-- tdd-lock … --> block: Map(path → blob ID),
// or null if there's no block.
export function parseHashBlock(text) {
  const block = /<!--\s*tdd-lock\s*\n([\s\S]*?)-->/.exec(text ?? "");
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
  lockFiles,
  changedLockedFiles,
  filesChangedSinceLock,
  scriptsAtLock,
  scriptsNow,
  approvedHashes,
  lockedBlobs,
}) {
  const problems = [];
  for (const file of lockFiles.filter((f) => !f.startsWith(TEST_ROOT))) {
    problems.push(`The lock commit changes ${file}, but a lock commit may only contain tests (${TEST_ROOT}).`);
  }
  for (const file of changedLockedFiles) {
    problems.push(`${file} is a locked test, but it has changed since the lock commit.`);
  }
  for (const file of new Set(filesChangedSinceLock.filter((f) => matchesAny(f, CHECK_MACHINERY)))) {
    problems.push(`${file} runs the checks, so it mustn't change after the tests are locked.`);
  }
  for (const name of CHECK_SCRIPTS) {
    if ((scriptsAtLock?.[name] ?? null) !== (scriptsNow?.[name] ?? null)) {
      problems.push(`package.json's "${name}" script has changed since the tests were locked.`);
    }
  }
  if (approvedHashes) {
    for (const file of lockFiles.filter((f) => f.startsWith(TEST_ROOT))) {
      const approved = approvedHashes.get(file);
      if (!approved) problems.push(`${file} is locked, but the test-reviewer didn't approve it (it's missing from the tdd-lock hashes).`);
      else if (approved !== lockedBlobs.get(file)) problems.push(`${file} isn't the version the test-reviewer approved.`);
    }
    for (const file of approvedHashes.keys()) {
      if (!lockFiles.includes(file)) problems.push(`${file} was approved by the test-reviewer, but it isn't in the lock commit.`);
    }
  }
  return problems;
}

function git(...args) {
  const result = spawnSync("git", args, { cwd: PROJECT_DIR, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, out: (result.stdout ?? "").trim() };
}
const lines = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const scriptsAt = (ref) => {
  const { ok, out } = git("show", `${ref}:package.json`);
  return ok ? JSON.parse(out).scripts ?? {} : {};
};

function main() {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const base = option("--base") ?? (git("rev-parse", "--verify", "--quiet", "origin/main").ok ? "origin/main" : "main");

  const commits = lines(git("log", "--first-parent", "--format=%H%x09%s", `${base}..HEAD`).out).map((line) => {
    const [sha, ...subject] = line.split("\t");
    return { sha, subject: subject.join("\t") };
  });
  const lock = findLock(commits);
  if (!lock) {
    console.log(`Lock check: no locked tests on this branch (no "${LOCK_PREFIX}" commit since ${base}).`);
    return;
  }

  const lockFiles = lines(git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", lock.sha).out);
  const testFiles = lockFiles.filter((f) => f.startsWith(TEST_ROOT));
  // Compared with the working tree, so uncommitted edits count too.
  const changedLockedFiles = testFiles.length ? lines(git("diff", "--name-only", lock.sha, "--", ...testFiles).out) : [];
  // Only this branch's own commits: changes that arrive by merging main are not the branch's doing.
  const filesChangedSinceLock = [
    ...lines(git("log", "--first-parent", "--no-merges", "--format=", "--name-only", `${lock.sha}..HEAD`).out),
    ...lines(git("diff", "--name-only", "HEAD").out),
  ];

  let approvedHashes = null;
  const hashFile = option("--hashes");
  const bodyEnv = option("--pr-body-env");
  if (hashFile || bodyEnv) {
    const text = hashFile ? readFileSync(hashFile, "utf8") : process.env[bodyEnv] ?? "";
    approvedHashes = parseHashBlock(text);
    if (!approvedHashes) {
      console.log(`Lock check: FAILED\n  - The tests were locked in ${lock.sha.slice(0, 7)}, but there's no <!-- tdd-lock --> block of approved hashes ${hashFile ? `in ${hashFile}` : "in the pull request's description"}.`);
      process.exitCode = 1;
      return;
    }
  }
  const lockedBlobs = new Map(testFiles.map((f) => [f, git("rev-parse", `${lock.sha}:${f}`).out]));

  const problems = lockProblems({
    lockFiles,
    changedLockedFiles,
    filesChangedSinceLock,
    scriptsAtLock: scriptsAt(lock.sha),
    scriptsNow: JSON.parse(readFileSync(`${PROJECT_DIR}package.json`, "utf8")).scripts ?? {},
    approvedHashes,
    lockedBlobs,
  });
  const summary = `${testFiles.length} test file(s) locked in ${lock.sha.slice(0, 7)} "${lock.subject}"`;
  if (problems.length) {
    console.log(`Lock check: FAILED (${summary})`);
    for (const p of problems) console.log(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`Lock check: passed (${summary}${approvedHashes ? ", matching the approved hashes" : ""}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
