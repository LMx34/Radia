# How we build Radia

How a change gets from an idea to the live site, and the ways of working that Claude Code supports on this project. `CLAUDE.md` holds the rules Claude follows. This page explains them for people.

- New here? Start with [`SETUP.md`](../SETUP.md) to get your computer ready, then read this page.
- Each person's own preferences (experience, how much explanation they want) go in their git-ignored `CLAUDE.local.md`. Copy `CLAUDE.local.example.md` to make one.

---

## The three ways to work

| What you're doing | How | Example |
|---|---|---|
| **A question, or looking something up** | Just ask Claude. No branch, no pull request. | "How does the reveal countdown work?" |
| **A normal change** (small or medium) | The [normal flow](#the-normal-flow): a branch, the gate, a review, a pull request. | Fix a typo in Settings, tweak a colour, adjust a page's wording |
| **A complex feature or a risky refactor** | The optional [test-first flow](#the-test-first-flow-feature-and-refactor): `/feature` or `/refactor`. | A "most-liked" crown on the Feed, a new privacy rule, reorganising how picks are saved |

For complex tasks, Claude **suggests** the test-first flow and **asks** whether you want it. It only starts if you say yes. You can also start it yourself by typing `/feature …` or `/refactor …`.

"Complex" roughly means one or more of these:
- several files or areas;
- the database rules or privacy;
- notifications;
- the reveal timing;
- a restructure where something could quietly break.

---

## Rules that always apply

- **Never work on `main`.** Every change is on its own branch and arrives through a pull request. GitHub blocks pushing to `main`.
- **Tests before merging.** `npm run gate` (and `npm run test:db` if the database changed) must pass before a pull request is opened, and GitHub's checks must be green before it's merged.
- **You merge your own pull request** once the checks are green. Merging deploys the live site. Claude may merge, but asks you first every time, and never deploys to Vercel directly. A pull request with a database migration is merged by a co-owner (Lewis, Ben or Sidd).
- **No rewriting shared history.** Claude asks before a force push, a rebase or amending a commit, on any branch. During a locked `/feature` or `/refactor` run, the hook refuses them outright.
- **The test database only.** Everyone works against the test Supabase project (`.env.development.local`). Live keys, `--live` commands and the live database are for the co-owners, and Claude asks before any of them.
- **Never commit secrets** (`.env` files, keys). The repository is public.
- **Privacy is enforced in the database** (row-level security), never only in page code.
- **British English** in everything the app shows.

---

## The normal flow

```mermaid
flowchart LR
  A[Pull main] --> B[Branch<br/>name/task]
  B --> C[Make the change<br/>commit each step]
  C --> D[npm run gate]
  D --> E[code-reviewer agent]
  E --> F[Push + pull request]
  F --> G[CI checks +<br/>Vercel preview]
  G --> H[Checks green:<br/>you merge]
  H --> I[Live site]
```

1. **Start from the latest `main`** and create a branch named `<your name>/<task>`, for example `ben/settings-typo`.
2. **Make the change**, committing after each working step with a clear message.
3. **Run the gate:** `npm run gate`, or `npm run gate -- --db` if the database changed. It runs every check CI runs (see [Checks](#the-checks)).
4. **Run the `code-reviewer` agent** on the branch. Give it only what was asked, in the requester's words, plus the branch name and `main`. It judges the work independently: it plans its own tests from the task, reads the change, runs the gate and returns a verdict. Fix what it finds and run it again, or say in the pull request why a finding was left.
5. **Push and open a pull request.** Explain in plain language what changed and how to try it. Mention the reviewer's verdict. Pushing creates a **Vercel preview**, a private copy of the site on the test database.
6. **CI runs** on the pull request (see [CI](#ci-on-github)). Its checks must be green.
7. **Merge.** Once the checks are green, you merge your own pull request. That deploys the live site.

If `main` moves on while you're working, update your branch from `main`, sort out any conflicts and run the gate again before merging.

### Database changes

These need extra care, because the live database holds real people's accounts and picks.
- **One person at a time,** agreed in the group chat first.
- Pull `main`, write the migration in `supabase/migrations/`, and apply it to the **test** project only.
- Regenerate `src/lib/database.types.ts`, then run `npm run test:db`, and `npm run test:db -- --shared` once before merging. It checks the privacy rules with temporary accounts: a stranger, a friend and a group-mate for every rule.
- A co-owner (Lewis, Ben or Sidd) applies the migration to the live database just before merging, and merges the pull request.
- If code on `main` would break with the new database, release in steps:
  1. code that works with both the old and the new database;
  2. then the migration;
  3. then the rest.

Details: `.claude/rules/database.md`.

---

## The test-first flow: `/feature` and `/refactor`

For complex work, Claude runs a pipeline where **the tests are agreed and locked before any code is written**, and three separate agents check the work. Two things make it hard to cut corners: the tests can't be quietly weakened to fit the code, and every reviewer judges the work without seeing how the author reasoned.

```mermaid
flowchart TD
  S["/feature description"] --> B[Branch<br/>name/feat-slug]
  B --> SP[Claude writes a spec]
  SP --> HA{You approve<br/>the spec?}
  HA -- change it --> SP
  HA -- approve --> TW[test-writer agent<br/>writes tests from the spec]
  TW --> RC[red-check:<br/>do the tests fail<br/>for the right reason?]
  RC --> TR{test-reviewer agent<br/>APPROVE?}
  TR -- "REJECT (max 3)" --> TW
  TR -- APPROVE --> L[Tests locked<br/>in their own commit]
  L --> IM[Claude writes the code<br/>until npm run gate is green]
  IM --> CR{code-reviewer agent<br/>APPROVE?}
  CR -- "REJECT (max 3)" --> IM
  CR -- APPROVE --> PR[Pull request with the spec<br/>and both verdicts]
  PR --> LM[Checks green:<br/>you merge]
```

### The steps

1. **Branch.** `<name>/feat-<slug>`, or `<name>/refactor-<slug>` for a refactor.
2. **Spec.** Claude explores the code and writes a short spec:
   - the goal, in your words;
   - numbered acceptance criteria;
   - edge cases;
   - privacy (stranger, friend, group-mate);
   - the functions the tests will call;
   - what's out of scope.

   **You approve it.** This is the only time you're asked. Everything after depends on the spec being right, so read it properly.
3. **Tests.** The `test-writer` agent writes tests from the spec alone. In a feature the code doesn't exist yet, so it also adds empty "stubs" so the tests can run.
4. **The red check.** `npm run red-check` proves each new test fails **for the right reason**: a wrong answer, not a crash. A test that crashes would also "fail", without proving anything.
5. **Test review.** The `test-reviewer` agent checks the tests against the spec:
   - every requirement is covered;
   - each test can actually fail;
   - the privacy cases are there.

   It returns APPROVE or REJECT. After a rejection, the same agent checks the fixes, so it doesn't read everything again. After three rejections, Claude stops and asks you what to do.
6. **Lock.** The approved tests are committed on their own, as `test(lock): <slug>`. From then on, on that branch, **nobody may change those tests, or the files that run the checks.**
7. **Code.** Claude writes the code until the locked tests and the full gate pass. If a locked test looks wrong, Claude stops and asks you. It never works around it.
8. **Code review.** The `code-reviewer` agent gets the spec as its task and judges the result. APPROVE or REJECT, again with a maximum of three rejections.
9. **Pull request.** It includes the spec, both reviews and the gate's result. You merge it as usual once the checks are green.

**`/refactor` is the same, except:**
- The spec describes the behaviour that must **not** change.
- The tests pin down how the code works today, and must pass **before and after** the restructure.
- There are no stubs.

### Who does what

| Step | Who | What it's allowed to see |
|---|---|---|
| Spec | Claude (your session), approved by **you** | your request and the code |
| Tests | `test-writer` agent (Opus) | the spec only |
| Test review | `test-reviewer` agent (Sonnet, read-only) | the spec and the tests only |
| Code | Claude (your session) | everything, but it can't change the locked tests |
| Code review | `code-reviewer` agent (Opus) | the spec and the branch |

### How the lock is enforced

- **A hook** in Claude Code (`.claude/hooks/test-lock.mjs`) refuses edits to locked tests and to the check setup while a run is locked. It also refuses rewriting Git history (amend, rebase, force push). It's a first line of defence: a cleverly built command could get past it.
- **`npm run lock-check`** is the real guard. It runs in the gate and as the `tdd-lock` check on every pull request. It fails if, after the lock commit:
  - a locked test changed (changes `main` made to a shared test file, brought in by merging `main`, are fine);
  - the check setup changed;
  - the locked files don't match exactly what the test-reviewer approved (their fingerprints are in the pull request's description).

  On GitHub it runs `main`'s own copy of the checker, so a branch can't get past it by editing the checker.
- **Unlocking** is something only a person does, by deleting the run's folder `.claude/tdd/<slug>/`. Claude never does it.

More detail: `.claude/rules/test-first.md`.

---

## The checks

### `npm run gate`: everything in one command

| Step | What it checks | About how long |
|---|---|---|
| lint | code style and common mistakes (ESLint) | 10s |
| typecheck | TypeScript types | 3s |
| unit tests | `npm test`: the app's server code, with stand-ins for Supabase and Next.js | 3s |
| logic tests | the reveal times, devices, previews and album colours | 4s |
| build | a production build (`next build`) | 10s to 3min |
| lock check | locked tests haven't changed (passes when nothing is locked) | 1s |
| audit | known security problems in dependencies (a warning only) | 2s |

Options:
- `npm run gate -- --fast`: just lint, types and unit tests, while you're coding.
- `npm run gate -- --no-build`: skip the build.
- `npm run gate -- --db`: also the database rules.

### How Claude runs the checks: the test server

Claude doesn't type `npm run gate` itself. It runs every check through a small local server, `radia-tests` (`scripts/test-server/`), that Claude Code starts from `.mcp.json`. This covers the main session and each agent (the test-writer, test-reviewer and code-reviewer).

- **Every run is recorded against a fingerprint of the exact code,** with that code's diff from `main`.
- **The same code gets the recorded result back straight away.** So when the code-reviewer runs the gate on code the main session has just checked, it gets that result in a second instead of waiting minutes. It can still trust it, because the server ran it, not the author.
- **The database rules are kept until something they read changes** (the migrations, their own tests and a few settings), for up to a day, so editing a page doesn't mean running them again. On the shared test project it's 2 hours, as that can change without the code changing.
- **Every result looks the same:** each check's status and time, then each failure with its file and line. A run ID lets anyone look deeper (the full output, the diff it ran on).
- **It doesn't change anything for you.** `npm run gate` works exactly as before. After pulling this change, restart Claude Code once. `/mcp` should then list `radia-tests` as connected.

Details for Claude: `.claude/rules/test-server.md`.

### Tests by kind

| Kind | Command | Where | Needs |
|---|---|---|---|
| Unit | `npm test` (`npm run test:watch` while editing) | `scripts/tests/unit/` | nothing: no database, server or internet |
| Logic | `npm run test:logic` | `scripts/tests/logic/` | nothing |
| Database rules | `npm run test:db` | `scripts/tests/database/rules.mjs` | Docker: it makes its own database on your computer (`-- --shared` uses the shared test project: don't run that at the same time as someone else) |
| Notifications | `npm run test:notifications` | `scripts/tests/notifications/` | the test project and `npm run dev` |
| Browser | `npm run test:feed-position` | `scripts/tests/browser/` | the test project, `npm run dev` (on the weekly schedule) and Chrome or Edge (found by itself, or set `RADIA_BROWSER` to its program file) |
| Link previews | `npm run test:link-previews` (`-- <preview address>` for a branch's Vercel preview) | `scripts/tests/link-previews/` | the test project, and `npm run dev` or a branch's preview (never the live site) |

A bug fix starts with a test that fails without the fix. The unit tests' stand-ins can't check the database's privacy rules, so those are always tested with `test:db`.

### CI on GitHub

Every pull request runs `.github/workflows/ci.yml` and `.github/workflows/tdd-lock.yml` on GitHub. They need no secrets.

| Check | What it runs | Blocks merging? |
|---|---|---|
| `quality` | lint + type check | yes* |
| `test` | unit + logic tests | yes* |
| `build` | production build | yes* |
| `tdd-lock` | locked tests unchanged and matching the approved fingerprints | yes* |
| `audit` | dependency security problems | no (for information) |
| `Vercel` | the preview deploy | (already reported by Vercel) |

\* These block merging once a repository admin turns them on as required checks in GitHub's settings ("Protect main" ruleset). Until then they're shown but don't block.

**Not in CI:** `test:db`, `test:notifications`, `test:feed-position` and `test:link-previews`. `test:db` needs Docker and isn't set up there yet, and the others need the test project's secret key and would collide with people's own runs, so run them yourself when your change touches the database, notifications, the Feed or link previews.

**Dependabot** opens weekly pull requests to update dependencies (minor and patch updates grouped; no major upgrades of Next.js or React). They go through the same checks, and a co-owner merges them once they're green.

---

## When something goes wrong

| Situation | What to do |
|---|---|
| The gate or CI fails | Read the failing step's output, fix it, commit, push again. CI runs on Linux, where file names are case-sensitive: an import whose case doesn't match the file passes on Windows but fails there. |
| `test:db` says "Not run" | Start Docker Desktop and try again, or use `npm run test:db -- --shared`. |
| A check fails oddly in `test:db -- --shared` | Someone else may be running it on the shared test project. Run it again. |
| A reviewer rejects three times | Claude stops and asks: another round, accept as is, or stop. You decide. |
| A locked test is wrong | Claude stops and asks. If the spec was wrong, a person deletes `.claude/tdd/<slug>/`, the spec is revised, and the tests are written and locked again. |
| Claude says an edit is "locked" | That's the hook. It's working as intended during a `/feature` or `/refactor`. |
| A change doesn't show up in `npm run dev` | Stop the server, delete `.next/dev`, start it again. |

---

## Where things live

| Path | What |
|---|---|
| `CLAUDE.md` | The product spec and the rules Claude follows |
| `.claude/rules/` | Detailed rules per area, which load automatically (`test-first.md`, `testing.md`, `database.md`, …) |
| `.claude/agents/` | The `test-writer`, `test-reviewer` and `code-reviewer` agents |
| `.claude/skills/` | The `/feature` and `/refactor` pipelines, with their spec and pull request templates |
| `.claude/skills/design-taste-frontend/` | A design skill for polishing how screens look. Each person installs it themselves, and Git ignores it (see `.claude/rules/design-skill.md`) |
| `skills-lock.json` | The pinned version of the third-party design skill (`npx skills@1.10.1 install --agent claude-code --frozen-lockfile` installs it) |
| `.claude/hooks/test-lock.mjs` | The hook that guards locked tests |
| `.claude/settings.json` | Permissions (what Claude must ask before doing) and the hook |
| `.claude/tdd/` | A run's spec, state and reviews (on your computer only, ignored by Git) |
| `scripts/gate/` | `npm run gate`, `red-check` and `lock-check` |
| `scripts/local-db/` | The local database that `npm run test:db` runs on, in Docker |
| `scripts/test-server/` | The `radia-tests` test server that Claude runs the checks through (listed in `.mcp.json`) |
| `.test-runs/` | The test server's record of runs, results, logs and diffs (on your computer only, ignored by Git) |
| `scripts/tdd/state.mjs` | Keeps track of a run (started, rejections, locked, done) |
| `scripts/tests/` | All the tests |
| `.github/workflows/ci.yml` | CI: quality, test, build, audit |
| `.github/workflows/tdd-lock.yml` | CI: the locked-tests check |
| `.github/dependabot.yml` | Dependency updates |
| `.github/pull_request_template.md` | The pull request template for the normal flow |

---

## Commands

```
npm run dev                        # the app at http://localhost:3000, on the test database
npm run gate                       # every check, as CI runs them
npm run gate -- --fast             # lint, types and unit tests only
npm run gate -- --db               # everything, plus the database rules
npm test                           # unit tests (npm run test:watch to re-run as you edit)
npm run test:db                    # database privacy rules (on your computer, needs Docker)
npm run test:db -- --shared        # the same on the shared test project, before merging a migration
npm run red-check -- --expect fail <test files>   # do new tests fail for the right reason?
npm run lock-check                 # have locked tests stayed unchanged?
node scripts/tdd/state.mjs show    # the current /feature or /refactor run on this branch
```

In Claude Code: `/feature <what it should do>` and `/refactor <what to restructure, and why>`.
