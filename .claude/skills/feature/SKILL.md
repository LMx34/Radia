---
name: feature
description: Radia's test-first pipeline for a new feature (spec → tests → lock → code → gate → review → pull request). Run it only when the user typed /feature, or said yes when you suggested it for a complex task. Never start it unprompted, and not for questions or small fixes.
argument-hint: <what the feature should do>
---

# /feature: $ARGUMENTS

Run the steps in order. Details, the rules of the lock and how to recover are in `.claude/rules/test-first.md`: read it now. Explain each step to the user briefly, at the level their `CLAUDE.local.md` asks for.

`<slug>` is a short kebab-case name for the feature (for example `most-liked-crown`). `state` means `node scripts/tdd/state.mjs`.

**Checks run through the test server** (`radia-tests`, see `.claude/rules/test-server.md`): `red_check` and `run_checks`, with `requested_by: "main"`, never the npm commands.
- The server records each result against the exact code, so when you check an agent's work, you get the agent's own run back at once if the code hasn't changed since. That is still an independent check, because the server ran it, not the agent.
- Don't ask for fresh runs without a reason.

## 0. Preflight

- The working tree must be clean (`git status --short`). If it isn't, stop and ask.
- `git switch main && git pull`.
- The user's branch prefix comes from `CLAUDE.local.md` ("My branches start with …"). If there isn't one, ask.
- Make sure `state show` reports no active run.

## 1. Branch

Create `<name>/feat-<slug>`, then run `state start feature <slug>`.

## 2. Spec: the only human checkpoint

- Explore the relevant code **read-only** (the area's `.claude/rules/` file, the feature folder, the database rules if it touches data).
- Write `.claude/tdd/<slug>/spec.md` from `.claude/skills/feature/spec-template.md`. Requirements, not a design:
  - The "Testable interface" names only what tests need to call: module paths, exported functions and their signatures, server actions, database functions.
  - Everything else about *how* is left to step 6.
- Show the user the spec in your message, then ask with AskUserQuestion: **Approve** / **Change something**. The question must name the spec file, because the user may not see your message while the question is open.
- Revise until they approve. Don't go on without an explicit approval.

## 3. Tests

- Launch the `test-writer` agent with **only**:
  - the spec path;
  - `mode: feature`;
  - the branch name.
- When it reports back, run `red_check` (`expect: "fail"`, its test files) yourself. Don't rely on its report: the server's result is the one that counts. If the writer's last red check was on this same code, it comes straight back.
- **False alarms:** the red check can call an older test "new" when its title is generated (`it.each`) or has escaped quotes, then object that it passes. Go on to step 4 only if every problem is one of those, by the strict test in `test-first.md` ("Known false alarm"): a row added to an `it.each`, or a `(whole script)` problem, is a real failure.
- If the red check fails for any other reason, send the run ID and its report back to the same agent (SendMessage) and repeat. This counts as a rejection (`state reject tests`).

## 4. Test review

- Launch the `test-reviewer` agent with **only**:
  - the spec path;
  - `mode: feature`;
  - the list of test files, helpers and expected outputs included, each marked **new** or **updated**. Take this from Git, not from the writer's report:
    - `git ls-files --others --exclude-standard scripts/tests` and the `A` lines of `git diff --name-status --no-renames --merge-base origin/main -- scripts/tests` are new;
    - that diff's `M` lines are updated. Mention any `D` lines as deleted.
- **REJECT:**
  1. Run `state reject tests`.
  2. Send the numbered findings to the same `test-writer` (SendMessage).
  3. Go back to step 3's red check.
  4. Send the **same** `test-reviewer` (SendMessage) only: "The tests have been revised", the list again, and whether the spec has changed. Never the writer's report or its arguments. Keep its agent ID from the launch for this.
     - Launch a new one only if that agent can't be reached (for example after a restart), or for a re-lock.
  - If the writer says a finding is wrong because the spec is unclear, ask the user, and correct the spec before the next round.
- **On the third rejection** (`state` exits with code 3), stop:
  - Summarise the open findings for the user.
  - Ask with AskUserQuestion: **another round** / **accept the tests as they are** / **stop here**.
- **APPROVE:** save the reviewer's whole report to `.claude/tdd/<slug>/test-review.md`.

## 5. Lock

1. Commit the stubs on their own (only `src/`): `chore(<slug>): stubs for the spec's interface`. Skip this if there are none.
2. Commit the tests on their own (only `scripts/tests/`): `test(lock): <slug>`.
3. Run `state lock`.

From now on the tests and the check machinery can't change. The hook blocks it, and `npm run lock-check` (in the gate and in CI) fails if they do.

## 6. Implement

- Write the code that makes the locked tests pass, following CLAUDE.md and the area's rules. Replace the stubs.
- Loop with `run_checks` (preset `fast`, or `unit_files` for the tests you're working on) and commit after each working step. Don't edit while a run is going, or its result comes back stale.
- If the change includes a migration, follow `.claude/rules/database.md` (local database first, then the test project, never the live one).
- Finish with `run_checks` preset `gate` (`gate-db` for database changes). It must pass. Keep its run ID for the pull request.
- **If a locked test looks wrong, stop and ask the user.** Never work around the lock, and never weaken a check.

## 7. Code review

- Launch the `code-reviewer` agent with **only**:
  - the spec's text as the task description;
  - the branch;
  - the base, `main`.
- **REJECT:**
  1. Fix the findings and commit.
  2. Run `state reject code`.
  3. Launch the reviewer again.
- **On the third rejection**, stop and ask the user, as in step 4.
- **APPROVE:** save its report to `.claude/tdd/<slug>/code-review.md`.

## 8. Pull request

- Make sure `main` hasn't moved on. If it has, merge it in, then run the gate again (`run_checks`: the code is new, so its checks run again).
- If the change includes a migration, run `run_checks` with `steps: ["db-shared"]` once, now that it's applied to the test project, and give its run ID in the pull request too.
- `git push -u origin <branch>`.
- `gh pr create` with a body built from `.claude/skills/feature/pr-body.md`. The test review's `<!-- tdd-lock … -->` block must be copied exactly: CI's `tdd-lock` check compares it with the locked files.
- Run `state done`.
- Give the user the pull request link. Merge only if the user asks, once GitHub's checks are green (Claude Code asks before `gh pr merge`). A pull request with a migration is merged by a co-owner (see CLAUDE.md, "Merging").
