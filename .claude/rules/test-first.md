---
paths:
  - "scripts/gate/**"
  - "scripts/tdd/**"
  - ".claude/tdd/**"
  - ".claude/skills/**"
  - ".claude/hooks/**"
---

# Test-first workflow: /feature and /refactor

It's optional. Claude suggests it for complex tasks and asks first (see CLAUDE.md, "Test-first workflow"). The skills (`.claude/skills/feature/`, `.claude/skills/refactor/`) hold the step-by-step. This file holds the rules behind them.

## Who does what

| Step | Who | Sees |
|---|---|---|
| Spec | the main session, approved by the user | the request and the code |
| Tests | `test-writer` (Opus) | the spec only (no code exists yet, in a feature) |
| Test review | `test-reviewer` (Sonnet, read-only) | the spec and the tests only |
| Code | the main session | everything, but can't change the locked tests |
| Code review | `code-reviewer` (Opus) | the spec as the task description, and the branch |

Pass each agent only what its description says. Never your reasoning, file lists or results: their value is in judging independently.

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

`npm run red-check -- --expect fail|pass <test files>` classifies every test:

| Result | Meaning |
|---|---|
| `pass` | it passed |
| `assertion` | it failed on an `expect`: the right reason for a new test |
| `wrong-error` | another error, such as a `TypeError` from a missing function |
| `crash` | its file didn't load |
| `skipped` | it was skipped or marked todo |

- **Feature mode:** every new test (one not on `main`) must be `assertion`, and older tests may only pass or fail on an assertion.
- **Refactor mode:** everything must pass.
- **Stubs:** in a feature, the test-writer creates **stubs** for the interface the spec names, so imports resolve. They have the right signatures and return neutral values, so the tests fail on assertions, not on crashes. They're committed separately and replaced by the implementation.

## The lock

- **The lock commit:** approved tests are committed on their own, with a subject starting **`test(lock):`** and only files under `scripts/tests/`. Then run `state lock`.
- **After the lock, on that branch, these must not change:**
  - the locked test files;
  - the **check machinery**: `vitest.config.mts`, `eslint.config.mjs`, `tsconfig.json`, `scripts/lib/vitest.mjs`, `scripts/tests/unit/support/`, `scripts/gate/`, `.github/workflows/`, and the test, lint and gate scripts in `package.json`. The list is in `scripts/gate/protected.mjs`.
- **Two layers enforce it:**
  - **The hook** (`.claude/hooks/test-lock.mjs`, PreToolUse) denies:
    - edits to those files through Edit, Write, MultiEdit and NotebookEdit;
    - shell commands that look like they write to them;
    - rewriting history (amend, rebase, hard reset, force push).

    It's a speed bump: a cleverly built command can get past it. It allows everything outside a locked run, and on any error.
  - **`npm run lock-check`** is the guard. It runs in `npm run gate` and as CI's `tdd-lock` check. In CI it also compares the locked files with the hashes in the pull request's `<!-- tdd-lock … -->` block, which the test-reviewer produced on approval (Git blob IDs, from `git hash-object`). That catches a lock commit rewritten after review.
- **Keeping up with `main`:** merge, don't rebase (rebasing is blocked while locked).

## When something goes wrong

- **A locked test looks wrong:** stop and tell the user. Never weaken it, skip it or work around it. If the user agrees the spec was wrong, the cleanest fix is a new run: delete `.claude/tdd/<slug>/`, revise the spec, and write and lock the tests again in a new `test(lock):` commit. `lock-check` uses the newest lock commit.
- **Three rejections:** the skill stops and asks the user. Don't reset the counters.
- **Unlocking by hand:** only a person does this, by deleting `.claude/tdd/<slug>/`. Claude never does it. The hook blocks it, and `state.mjs` has no unlock.
- **Abandoning a run:** `node scripts/tdd/state.mjs done`, then delete the branch if it's not needed.
