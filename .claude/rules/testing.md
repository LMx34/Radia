---
paths:
  - "scripts/**"
  - ".review-tests/**"
---

# Testing

## How Claude runs them

Claude runs every check below through the test server, `radia-tests`, never the npm commands. The npm commands are for people and CI. The tool for each:

| Check | Tool |
|---|---|
| the gate (`npm run gate`) | `run_checks` with a preset |
| `npm test` | `run_checks` with `steps: ["unit"]` (or `unit_files`) |
| `test:db` | `run_checks` with `steps: ["db"]` |
| `test:db -- --shared` | `run_checks` with `steps: ["db-shared"]` |
| `red-check` | `red_check` |
| `test:notifications`, `test:feed-position` and `test:link-previews` | `run_script` |
| the code-reviewer's own scripts | `run_review_test` |

The server records each result against a fingerprint of the exact code, so the same code gets its recorded result back instead of a second run. See `.claude/rules/test-server.md`.

## Where the tests live

All tests are in `scripts/tests/`, one folder per kind:

- `unit/`: **`npm test`**, the app's own server code (server actions, API routes, the proxy, notifications) and Home's stereo (`unit/stereo/`, rendered to markup), with Vitest. See "Unit tests" below.
- `database/rules.mjs`: `npm run test:db`.
- `logic/`: small checks of single `src` files (`test:time`, `test:device`, `test:previews`, `test:colours`).
- `notifications/notifications.mjs`: `npm run test:notifications`.
- `browser/`: checks in a real browser (headless Chrome or Edge at phone size) against `npm run dev`, with `headless.mjs` as their kit (`npm run test:feed-position`).
- `link-previews/invite-previews.mjs`: `npm run test:link-previews`.

Scripts that aren't tests live beside it in `scripts/setup/`, `scripts/maintenance/` and `scripts/lib/`.

## Unit tests

- **`npm test`** runs them once and **`npm run test:watch`** re-runs them as you edit. They need no database, dev server or internet, so run them before every pull request.
- **One file per area,** in `scripts/tests/unit/<area>/` (for example `unit/proxy/update-session.test.ts`). `src` files are imported with `@/`, as in the app.
- **Stand-ins** (`unit/support/`), swapped in for every test by `setup.ts`:
  - `fake-supabase.ts`: `createClient()` and `createAdminClient()` return a fake that records each call and answers with what the test queued, e.g. `fake().answer("rpc:add_friend", { data: [...] })`. Check calls with `fake().callsFor("table:picks")` or `fake().argsOf(...)`.
  - `user.ts`: `getCurrentUser()` returns a test user; `signOut()` makes it a logged-out visitor.
  - `next.ts`: `redirect()` throws a `Redirect` (check with `rejects.toMatchObject({ url: "/login" })`), `after()` callbacks wait for `runAfter()`, and `setRequestHeaders()` sets what `headers()` returns.
- **A bug fix starts with a test** that fails without the fix.
- **These don't replace `test:db`.** The fakes can't check the database's rules, so privacy rules are still tested against a real one.
- `npm test` goes through `scripts/lib/vitest.mjs`, which works around a Windows quirk (a terminal opened in `c:\` instead of `C:\`). Use it rather than `npx vitest`.

## Database rules

- **`npm run test:db`** checks the database rules with temporary accounts, on a database of this computer's own, in Docker, built from this branch's migrations (`scripts/local-db/`, see `test-server.md`).
- **`npm run test:db -- --shared`** runs the same checks on the shared test project: once before merging a migration, or when there's no Docker.
- **Cases.** Every visibility rule needs cases for a stranger, a friend and a group-mate.

## Other checks

- **`npm run test:device`** checks how devices and browsers are told apart (`src/features/first-run/device.ts`).
- **The rest:** `npm run test:notifications`, `npm run test:time` and `npm run test:previews`.
- **`npm run test:feed-position`** checks that the Feed remembers your place, in a headless browser with scroll anchoring off (as on an iPhone): Home and back, a cover loading late, the comments sheet, the reveal starting at the top and never replaying, a deleted post, and more.
  - Its Back and "← Back" steps only show nothing moves you away. In Chrome and Edge the browser puts the scroll back by itself on Back, which would hide a Feed that forgot its place (iPhones don't). Telling Back from a link is covered by `unit/navigation/coming-back.test.ts`.
  - It needs `npm run dev` on the weekly schedule, and makes temporary test accounts with picks. It finds Chrome or Edge by itself; otherwise set `RADIA_BROWSER` to its program file. Run it when a change touches the Feed, the reveal or moving between pages.
- **`npm run test:link-previews`** checks invite links' preview cards the way iMessage, WhatsApp and the like see them, logged out: the words, the pictures, people still going to sign-up, odd names, unknown and replaced codes. It runs against `npm run dev`, or a branch's Vercel preview with `-- <preview address>` (never the live site), with temporary test accounts, and `--pictures=<folder>` saves the pictures to look at. Run it when a change touches the preview cards, the proxy or sign-up.

## In CI

- **On every pull request,** GitHub Actions runs four required checks: `quality` (lint and `npm run typecheck`), `test` (`npm test` and `npm run test:logic`) and `build` (`next build`) in `.github/workflows/ci.yml`, and `tdd-lock` (locked tests from a `/feature` or `/refactor` run haven't changed, checked with the base branch's copy of the checker) in `.github/workflows/tdd-lock.yml`. A fifth, `audit`, is for information only.
- **Locally,** `npm run gate` runs the same checks in one go (see `.claude/rules/test-first.md` for `red-check` and `lock-check`). Claude runs them through the test server's `run_checks`, with the same steps.
- **Not in CI:** `test:db`, `test:notifications`, `test:feed-position` and `test:link-previews`. `test:db` needs Docker and isn't set up there yet, and the others need the shared test project's secret key and would collide with people's own runs, so run them yourself when your change touches the database, notifications, the Feed or link previews.
- **CI runs on Linux,** where file names are case-sensitive. An import whose case doesn't match the file passes on Windows but fails there (and on Vercel).

## Things to know

- **The test project is shared,** so two people running `test:db -- --shared` at once can trip each other up. If a check fails oddly, run it again.
- **`.browser-shots/`** isn't in `.gitignore` or the lint ignores (since #18). An old copy left in a working folder makes `npm run lint` crawl it for minutes, so delete or move it.
- **Demo data.** The test project has demo accounts ("Sam (demo)", "Alex (demo)", "Jordan (demo)", "Riley (demo)", "Casey (demo)") and the "Radia Demo" group. Don't delete them.
- **The code-reviewer's tests** stay in `.review-tests/`. They only confirm its findings, and it doesn't propose them for `scripts/tests/`. It runs them with the test server's `run_review_test`, which reads their `PASS`/`FAIL` lines.
- **The test server's record** is in `.test-runs/` (git-ignored). The hook stops Claude writing to it. Delete the folder yourself to start afresh.
