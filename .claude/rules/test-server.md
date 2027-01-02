---
paths:
  - "scripts/test-server/**"
  - "scripts/gate/**"
  - "scripts/tests/**"
  - ".review-tests/**"
  - ".claude/agents/**"
  - ".claude/skills/feature/**"
  - ".claude/skills/refactor/**"
---

# The test server (`radia-tests`)

Claude runs Radia's checks through one local MCP server, `radia-tests` (`scripts/test-server/`, listed in `.mcp.json`). That applies to the main session and every agent. The npm commands (`npm run gate`, `npm test`, `npm run test:db`…) stay for people in a terminal and for CI.

## Why

- Every run is recorded against a **fingerprint** of the exact code it ran on, with that code's diff from `main`.
- Ask again for the same code and the recorded result comes straight back.
- So agents don't have to take each other's word, or repeat each other's runs. Each one asks the server, which is a witness none of them wrote:
  - the test-writer's red check;
  - the main session's check of it;
  - the test-reviewer's;
  - the main session's gate;
  - the code-reviewer's gate.

  Each check runs once for the same code.

## The rules for Claude

1. **Run checks only through the server's tools,** not with npm commands.
   - If the server isn't connected (the tools are missing), say so to the user and fall back to the npm command.
   - Don't silently switch.
2. **Reuse is the point.**
   - `run_checks` and the other run tools reuse a valid recorded result by themselves.
   - A result marked `[reused from run …]` is as good as a fresh one: it was run on exactly this code.
   - Don't ask for a fresh run to "double-check".
3. **Ask for a fresh run** (`fresh: { steps, reason }`, or `fresh_reason`) only when the result can't be trusted any more, and give the reason. The reason is recorded. For example:
   - a `db-shared` check that failed oddly (the test project is shared);
   - a migration someone else just applied to the test project;
   - a dev server that was restarted.
4. **Pass on run IDs, not summaries.** When you report results (to the user, to another agent, in a pull request), give the run ID. Whoever reads it checks with `get_run` or `lookup` rather than re-running.
5. **Don't edit files while a run is going.**
   - The server takes the fingerprint before and after each check.
   - If the files changed in between, the result is marked **STALE** and isn't recorded. Ask again once the edits are done.
6. **Never write to `.test-runs/`.** The test-lock hook refuses it, at all times. Reading it is fine, but use the tools.

## The tools

| Tool | What it does |
|---|---|
| `run_checks` | The gate's checks on the code as it is now: preset `fast` (lint, typecheck, unit), `gate` (the default), `gate-db` or `no-build`, or a list of `steps` (`lint`, `typecheck`, `unit`, `logic`, `build`, `lock-check`, `audit`, `db`, `db-shared`). `unit_files` narrows the unit step. |
| `red_check` | `npm run red-check -- --expect fail\|pass <files>`. With `database/rules.mjs` among the files, the `db` check runs first (or its recorded result is used) and the red check judges that. The report lists the script's own failures too, and `get_log` with `step: "db"` has every line, so never run `db` as well. `shared_db: true` uses the test project, only when there's no Docker. |
| `run_script` | `notifications`, `feed-position` (needs `npm run dev`) or `link-previews` (`args: [preview address]`, or nothing for `npm run dev`). Refuses the live site. |
| `run_review_test` | One of the code-reviewer's own scripts in `.review-tests/`, with Node. |
| `lookup` | What's recorded for some code, without running anything: the working tree (no arguments), a `commit`, or a `base` plus a `diff`. `base` must be the commit the diff was taken from: for `git diff main...HEAD` that's `git merge-base main HEAD`, not `main`. Include untracked files in the diff (`git add -N` first, or diff a temporary index). A diff can only be looked up, not run: to test it, apply it in a worktree and pass `worktree`. |
| `get_run` | A run's report. With `step`, every failure of that check. With `wait_seconds`, waits for a run that's still going. |
| `get_log` | A check's full output: `grep` (with 2 lines around each match), or page with `offset` and `limit`. |
| `get_diff` | The code a run tested, as a diff from where its branch left `main` (`path` filter, `stat_only`). |
| `list_runs` | Recent runs, one line each. |
| `compare_runs` | Which files changed between two runs' code, and their results side by side. |

- Every run tool takes `requested_by` (`main`, `test-writer`, `test-reviewer`, `code-reviewer`), which is shown in the run's record.
- Every run tool takes `worktree`, to run in a `git worktree` of this repository rather than the main checkout.
- A run tool waits up to `wait_seconds` (default 540). A longer run carries on, and `get_run` with `wait_seconds` picks it up.

## The standard report

Every run comes back in the same shape:

```
Run 20261215-143201-7f3a: FAILED (unit tests)
Code: ben/x @ 40afc01 + uncommitted changes · fingerprint 3f9a1c2d4e5f · 3 file(s) changed from origin/main
Asked for by: code-reviewer

  ✓ lint        pass     12s  0 error(s), 3 warning(s)  [reused from run 20261215-140000-aaaa, 31 min ago]
  ✗ unit tests  fail      4s  310 passed, 1 failed
      1. scripts/tests/unit/posts/likes.test.ts:42 › likes › counts once
         AssertionError: expected 2 to be 1

Next: get_log({ run_id: "20261215-143201-7f3a", step: "unit", grep: "…" }) …
```

- **Marks:** ✓ pass, ✗ fail, ! warn (the audit), ⚠ error, stale or interrupted, – skipped.
- **Failures:** the report shows up to 8 per check, each with its file and line where the output gives them. `get_run` with `step` lists them all.

## How long a result stays valid

The key of a result is:
- the fingerprint;
- the check and its arguments;
- a hash of `.env.development.local` and `.env.local` (never their contents);
- Node's version;
- whatever else the check depends on.

| Check | Valid for |
|---|---|
| lint, typecheck, unit, logic, build | as long as the code is the same |
| lock-check | the same code, commit and `main` (it reads the branch's history) |
| a check that timed out | never kept: the next request runs it again |
| red-check | the same code and `main`, and the same database run if it includes `database/rules.mjs` |
| `db` (`test:db`, on the local database) | 24 hours, while the files it reads are the same |
| `db-shared` (`test:db -- --shared`) | 2 hours, while the files it reads are the same: the test project can change without the code changing |
| review tests | 2 hours, and the same contents of the script's `.review-tests/<folder>/` |
| notifications, feed-position, link-previews | 30 minutes |
| audit | 24 hours |

**The database checks are kept for the files they read, not for the whole code** (`DATABASE_INPUTS` in `steps.mjs`: the tests, `scripts/local-db/`, `scripts/lib/`, the migrations, `src/config.ts`, `weekly-time.ts` and the packages). So editing a page or a doc doesn't throw the result away, or make a run that's going stale. If `rules.mjs` loads another file, add it to the list (a unit test checks).

## The local test database

`db` runs on Supabase's own services in Docker on this computer (`scripts/local-db/`), with this branch's migrations.
- **No waiting.** It has no login limit, and nobody else's run can interfere. Never sleep before a run.
- **It looks after itself.** It starts when it's needed, is rebuilt (about 35 seconds) when the migrations differ from the ones it was built with or a run was stopped part-way, and stays up for the next run. So a migration needn't be applied to the test project before its checks run.
- **One per computer.** Worktrees share it and wait for each other.
- **"Not run"** means this computer couldn't run it, usually because Docker isn't running: read the message and tell the user. (A migration that won't apply is a failure, with Postgres's error.) If they can't start it, use `db-shared` (and `shared_db` for `red_check`), and say so in the pull request. Never switch silently.
- **Only `test:db` runs the rules.** `rules.mjs` refuses to run directly, as it must be told which database to use.
- **`db-shared` once before merging** a pull request with a migration, after applying it to the test project. It catches what only the hosted project can show (settings, grants or a migration that wasn't applied).
- **Its settings** are `scripts/local-db/config.json`. Never copy its raised limits into `supabase/config.jsonc`, which is for the hosted projects.
- People can use `npm run db:local -- status`, `stop` (frees about 750 MB) or `rebuild`.

## How it works

- **The fingerprint** is a Git tree hash of every file Git would commit, as it is on disk: tracked files and untracked ones that aren't ignored. It's made with a throwaway index, so the real index and the files are never touched.
  - A commit, or a base plus a diff, gives the same hash for the same code. So `lookup` finds results for a diff an agent hands over.
  - Ignored files (`.review-tests/`, `.env*`, `node_modules/`) aren't part of it. That's why the env files are hashed separately, and why the server's lint leaves out `.review-tests/` (CI never sees that folder either).
- **One check at a time** on this computer (the `lock/` folder). Checks share `.next/`, the test databases and the CPU.
  - A second request for the same check waits, then finds the first one's result.
  - The lock of a server that has stopped is released by itself.
- **The record** is in `.test-runs/` (git-ignored), with these folders:
  - `results/` (the cache);
  - `runs/`;
  - `logs/<run>/`;
  - `code/<fingerprint>.json` and `.patch` (where it came from, and its diff from `main`).

  Runs older than 30 days (or beyond the newest 400) are tidied away when the server starts. To start afresh, a person deletes the folder.
- **Code:** `scripts/test-server/`, with these parts:
  - `server.mjs` (the tools);
  - `runner.mjs` (running and reusing);
  - `fingerprint.mjs`;
  - `store.mjs`;
  - `steps.mjs` (each check's command, parser and expiry);
  - `parse.mjs`;
  - `report.mjs`.

  Its tests are `scripts/tests/unit/tooling/test-server.test.ts`.
  - It's check machinery (`scripts/gate/protected.mjs`), so it can't change during a locked `/feature` or `/refactor` run.

## Adding a check

Add it to `STEPS` in `steps.mjs`:
- its command;
- a parser from `parse.mjs` (most scripts print `PASS`/`FAIL` lines, which `parsePassFail` reads);
- `ttlMinutes` if it depends on anything outside the code.

Then expose it through a tool in `server.mjs`, and add it to the table above.

## Setup

- `.mcp.json` starts the server with `node scripts/test-server/server.mjs`.
- `.claude/settings.json` turns it on (`enabledMcpjsonServers`), and lets its read-only tools run without a prompt: `lookup`, `get_run`, `get_log`, `get_diff`, `list_runs` and `compare_runs`.
  - The tools that run code (`run_checks`, `red_check`, `run_script` and `run_review_test`) ask first, as `npm test` does in Bash, because they run test files and scripts that an agent may have written.
  - The test-lock hook doesn't see MCP calls, so that prompt is the guard.
  - A person may allow them in their own `.claude/settings.local.json`.
- After pulling this change, restart Claude Code. `/mcp` should list `radia-tests` as connected. If Claude Code asks whether to trust the project's MCP servers, approve `radia-tests`.
