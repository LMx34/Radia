---
paths:
  - "scripts/gate/**"
  - "scripts/tdd/**"
  - ".claude/tdd/**"
  - ".claude/skills/feature/**"
  - ".claude/skills/refactor/**"
  - ".claude/hooks/**"
---

# Test-first workflow: /feature and /refactor

It's optional. Claude suggests it for complex tasks and asks first (see CLAUDE.md, "Test-first workflow"). The skills (`.claude/skills/feature/`, `.claude/skills/refactor/`) hold the step-by-step. This file holds the rules behind them.

## Who does what

| Step | Who | Sees |
|---|---|---|
| Spec | the main session, approved by the user | the request and the code |
| Tests | `test-writer` (Opus) | the spec only (no code exists yet, in a feature) |
| Test review | `test-reviewer` (Sonnet, read-only) | the spec and the tests only (each file marked new or updated). The same agent reviews every round |
| Code | the main session | everything, but can't change the locked tests |
| Code review | `code-reviewer` (Opus) | the spec as the task description, and the branch |

Pass each agent only what its description says. Never your reasoning, file lists or results: their value is in judging independently.

Every check (the red check and the gate) runs through the test server, `radia-tests` (`.claude/rules/test-server.md`).
- **The server is the witness, not the agents:** a result it hands back was run by it on exactly that code.
- So each agent and the main session still checks for itself, but checking the same code again costs nothing.

## The run's files

- `.claude/tdd/<slug>/` is git-ignored and holds `spec.md`, `state.json`, `test-review.md` and `code-review.md`.
- `node scripts/tdd/state.mjs` is the only thing that changes `state.json`:
  - `start`;
  - `reject tests|code`, which exits 3 at the third rejection, meaning stop and ask the user;
  - `lock`;
  - `done`;
  - `show`;
  - `hashes <files>`.

## Fails for the right reason

`npm run red-check -- --expect fail|pass <test files>` (for Claude, the test server's `red_check` tool) classifies every test:

| Result | Meaning |
|---|---|
| `pass` | it passed |
| `assertion` | it failed on an `expect`: the right reason for a new test |
| `wrong-error` | another error, such as a `TypeError` from a missing function |
| `crash` | its file didn't load |
| `skipped` | it was skipped or marked todo |

- **Feature mode:** every new test (one not on `main`) must be `assertion`, and older tests may only pass or fail on an assertion.
  - **Known false alarm:** it tells older tests by looking for their exact titles in `main`'s source. A title that's generated (`it.each`, `$name`, `%s`) or has escaped quotes never matches, so that older test counts as new, and the check fails because it passes.
    - Ignore it only if that exact case is in `git show origin/main:<file>` (for a generated title, its row of data as well as the title's template) and the branch hasn't changed the case or its assertions. Don't change the test, or leave its file out.
    - A row added to an existing `it.each` is a new test, so its failure is real.
    - A `(whole script)` problem is always real: none of the script's new cases failed.
- **Refactor mode:** everything must pass.
- **Stubs:** in a feature, the test-writer creates **stubs** for the interface the spec names, so imports resolve. They have the right signatures and return neutral values, so the tests fail on assertions, not on crashes. They're committed separately and replaced by the implementation.

## The lock

- **The lock commit:** approved tests are committed on their own, with a subject starting **`test(lock):`** and only files under `scripts/tests/`. Then run `state lock`.
- **After the lock, on that branch, these must not change:**
  - the locked test files: every file from **every** lock commit, at the version in the newest lock commit that contains it, plus any changes `main` makes to them that arrive by merging it in (see "Keeping up with `main`"). Uncommitted edits count too;
  - the **check machinery**: `vitest.config.mts`, `eslint.config.mjs`, `tsconfig.json`, `scripts/lib/vitest.mjs`, `scripts/tests/unit/support/`, `scripts/gate/`, `scripts/test-server/`, `.github/workflows/`, and the test, lint and gate scripts in `package.json`. The list is in `scripts/gate/protected.mjs`. Changes that arrive by merging `main` are fine, and changes made in the branch's own commits (merge commits included) are not.
- **Two layers enforce it:**
  - **The hook** (`.claude/hooks/test-lock.mjs`, PreToolUse) denies:
    - edits to those files through Edit, Write, MultiEdit and NotebookEdit;
    - shell commands that look like they write to them;
    - rewriting history (amend, rebase, hard reset, force push).

    It also refuses, at all times, any write to `.test-runs/`, the test server's record of results.

    It's a speed bump: a cleverly built command can get past it. It allows everything outside a locked run, and on any error. It errs on the side of caution, so a harmless command that names a locked file and redirects output (`node scripts/gate/lock-check.mjs > out.txt`) is refused too. Run such a command without the redirect.
  - **`npm run lock-check`** is the guard. It runs in the gate (`npm run gate`, and the test server's `gate` presets) and as the `tdd-lock` check (`.github/workflows/tdd-lock.yml`).
    - In CI it runs the **base branch's copy** of `scripts/gate/`, so a pull request can't pass by weakening the checker. Changes to the workflow files themselves still need a person's eye.
    - It also compares every locked file with the hashes in the pull request's `<!-- tdd-lock … -->` block, which the test-reviewer produced on approval (Git blob IDs, from `git hash-object`). That catches a lock commit rewritten after review.
    - It re-runs when the description is edited, so fixing the block doesn't need a new push.
- **Keeping up with `main`:** merge, don't rebase (rebasing is blocked while locked).
  - **If `main` changed a locked test** (a file several features share, such as `database/rules.mjs`), the merge brings that change in, and the lock check accepts it as long as the merge's result for that file is exactly Git's automatic merge. Main's change was reviewed in its own pull request, and the approved hashes stay those of the locked version.
  - **If `main` moves or deletes a locked test,** stop and ask the user. A merge that moves or deletes it fails the lock check. If `main` deleted it, Git reports a conflict instead, and keeping the branch's copy passes the check but would bring the file back on `main` when the pull request merges.
  - **If the merge conflicts in a locked test,** or anything else in the merge changes it, that's a change on the branch, so it needs a re-lock. A person unlocks the run (see "When something goes wrong"). Then keep the locked version in the merge commit (`git checkout --ours -- <file>`), and after the test review, commit the resolved version as a new `test(lock):` commit.
  - **Never leave out `main`'s change to a locked test.** A merge that keeps the locked version unchanged (`checkout --ours`, `-X ours`, `-s ours`) passes the lock check, as it always has, because it's the first step of the re-lock above. Without the re-lock, merging the pull request would quietly undo `main`'s reviewed change to that test.

## When something goes wrong

- **A locked test looks wrong:** stop and tell the user. Never weaken it, skip it or work around it. If the user agrees the spec was wrong:
  1. A person deletes `.claude/tdd/<slug>/`.
  2. Revise the spec, and start again from the tests: `test-writer`, red-check, `test-reviewer` over **all** the run's test files.
  3. Commit the changed tests as a new `test(lock):` commit.
  4. The pull request's hash block must come from that new review and cover every locked file. Earlier locked files stay locked at their last locked version.
- **Three rejections:** the skill stops and asks the user. Don't reset the counters.
- **Unlocking by hand:** only a person does this, by deleting `.claude/tdd/<slug>/`. Claude never does it. The hook blocks it, and `state.mjs` has no unlock.
- **Abandoning a run:** `node scripts/tdd/state.mjs done`, then delete the branch if it's not needed.
