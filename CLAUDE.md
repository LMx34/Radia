# Radia

Radia is a "song of the week" web app for groups of friends, a bit like BeReal for music.

- Each week, everyone picks one song.
- All picks are revealed at once, every Sunday at 1pm Brisbane time.
- They stay visible all week so people can talk about them.
- You only ever see the songs of your friends and the people in your groups.

The live site is https://radia-omega.vercel.app. Friends have used it since 26 November 2026.

Detailed rules for each area are in `.claude/rules/`. They load automatically when you work on matching files (see "Rules by area" below).

## Rules that always apply

- **Never commit or push to `main`.** Work on a `<name>/<task>` branch, run the tests (the gate, see "Before opening a pull request") and open a pull request. Merge only once its checks are green.
- **Claude runs tests through the test server.**
  - The main session and every agent run checks with the `radia-tests` MCP tools (`run_checks`, `red_check`, `run_script`, `run_review_test`), never with npm commands. The npm commands are for people and CI.
  - Each result is recorded against a fingerprint of the exact code, and the same code gets the recorded result back. So trust a result the server hands back (and pass on its run ID), rather than re-running it.
  - Ask for a fresh run only with a reason, such as a check on the shared test project that failed oddly.
  - The database rules run on this computer's own database in Docker, and never need a wait between runs.
  - If the tools aren't there, tell the person and fall back to npm.
  - Details: `.claude/rules/test-server.md`.
- **Test project only.** Collaborators use the test Supabase project (`.env.development.local`). Never use live keys, `--live` commands or the live database. (The one exception is a co-owner's read-only reporting login, see "Privacy and security".)
- **Secrets.** Never commit `.env` files, and never print keys.
- **Privacy is enforced in the database** (row-level security), never only in page code (see "Privacy and security").
- **Never delete real data.** The live database holds real people's accounts and picks.
- **British English** in all text the app shows to users.
- **Next.js 16 differs from your training data.** Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code: @AGENTS.md

## Key concepts

- **The week.**
  - The reveal is Sunday 13:00, Australia/Brisbane (UTC+10, no daylight saving). It's one setting: `REVEAL_SCHEDULE` in `src/config.ts`.
  - A week is identified by its reveal timestamp (`reveal_at`).
  - Until the reveal, each person can pick, change or caption their song for the upcoming week.
  - At the reveal, picks lock and become visible to the picker's connections. They stay on the Feed until the next reveal.
  - People who didn't pick don't appear that week.
  - **Locked in.** Friends and group-mates can see who has picked for the upcoming reveal, but never which song.
    - A group's page has "7/12 locked in" and a jade ring on each member who's picked.
    - People has the same ring on each friend who's picked.
    - Home says "3 of your friends have locked in their song of the week!", or nudges you to be the first.
    - Changing your song keeps you locked in, and removing your pick undoes it. Each reveal starts again from nobody.
  - **Streaks** count the revealed weeks in a row someone has picked, back from the latest reveal. They only change at a reveal (up by 1, or back to 0), and a pick for the upcoming reveal never counts, so a streak never shows whether someone has picked yet. Among friends and group-mates that's no longer secret anyway (see "Locked in").
- **Connections.** You're connected to someone if you're friends or share at least one group.
  - **Friends** are always mutual. You become friends by:
    - entering someone's personal code;
    - scanning their QR code or opening their `/add/CODE` link;
    - a friend request that's accepted (found by searching names on People).
  - **Groups** have their own invite code and `/join/CODE` link, and each gets its own colour. The creator can remove members and replace the code. A person can be in several groups.
  - **The owner account** (Lewis) is set in the one-row `app_settings` table. While its switch is on, every new account automatically becomes Lewis's friend.
- **Social.** Posts have likes and comments. Everyone who can see a post sees all of them, whoever made them. Comments can be liked too, and the most liked come first, but who liked a comment is never shown.
- **Golden records** (from the reveal on 3 January 2027). Each week, each person gives one to their favourite of the songs other people picked, and can move it or take it back until the next reveal. The post turns gold for them, everyone who sees the post sees how many it has, and the person who picked the song is told who gave it. Everyone who sees the post can see who gave it one.
- **Notifications.** Web Push notifications: the Saturday 1pm last call and the Sunday 10am reminder (both only if you haven't picked, and both say how many of your friends have and name up to three, closest first), the 1pm reveal, the Midweek Mix opening and closing, friend requests, accepted requests, being added to a group, comments on your song and golden records given to it. (Admins also get one when the weekly report is ready, with no switch.) Each kind has a switch (the two reminders share one, as do the two Midweek Mix ones).
- **Phone-first.** Designed for a phone screen about 390px wide, and installable on the Home Screen like an app, with a first-run setup on each device. It should still look fine on desktop.

## Privacy and security

- **Visibility rule.** You can see someone's songs, profile, past picks and streak only if you're connected to them. Row-level security enforces this.
  - **What's on a post** (Lewis, 2 January 2027): if you can see a post or a Midweek Mix answer, you see every like, comment, reply and golden record on it, and who made them, connected to you or not. Everyone sees the same numbers. People who aren't your friends are marked.
- **Before the reveal,** nobody may read another person's pick.
  - **The one exception is "locked in":** your friends and group-mates can see whether you've picked for the upcoming reveal (yes or no only), never which song.
  - Only three database functions give this out: `group_lock_ins` (for groups you're in), `friend_lock_ins` (for your own friends) and `reminder_friends` (for the pick reminders: each person's own friends, and only the app's server may call it). The picks table's own rules are unchanged.
  - Strangers can't see even that.
- **Strangers** see only your name, current profile photo and the friends you have in common, through name search, friend requests and what you've liked or written on a post they can see. Their view of your profile has nothing else but "Add friend". Anyone can find anyone by name, and there's no setting to hide.
- **Personal codes** can be read only by their owner.
- **Accounts are created only by the app's server, or by Google login.**
  - Supabase's "Allow new users to sign up" is on (Google needs it), but the `before_user_created` auth hook refuses every sign-up through the public key except Google ones. (It doesn't run for the server's own sign-ups, which use the secret key.) Email confirmation stays off.
  - There's one account per email address, and email sign-up addresses aren't verified.
  - The first time an email account logs in with Google (same address), its password is replaced with one nobody knows and its other logins end, so it logs in only with Google from then on. This locks out anyone who registered someone else's address.
- **Logged out,** you can only open login, sign-up and the invite links. Link-preview services (iMessage, WhatsApp…) opening an invite link get its preview card, which shows only the person's or group's name.
- **Profile photos** are in a private bucket, served through `/api/avatars/…` so the storage rules apply.
- **Notification keys** live only in each Supabase project's Vault, never in the code.
- **When checking the live database,** print counts only. Never print anyone's email, or picks for a reveal that hasn't happened yet.
- **Test changes to the rules** with strangers, friends and group-mates. `npm run test:db` does this.
- **Previews are public** (Vercel's login is off), so treat anything on the test project as public too.
- **The reporting login** (`radia_reporter`) is for reading the `reporting` views only: anonymous IDs, dates and counts, never names, emails, songs, text or anything about an upcoming reveal. It's the one way Claude Code may read the live database, for a co-owner's weekly report, and only with `select`. Its password stays on the co-owner's own computer.
- **The admin centre** (`/admin`) opens only for accounts in the `admins` table, and shows "not found" to everyone else. Admins see names, counts and timings, never email addresses, songs or anyone's upcoming pick. The one place they read what someone wrote is the feedback survey, which tells people so. Visits, timings and reveal opens are written only for the caller, and nobody reads them directly, their own included. The plan is `docs/specs/admin-centre.md`.
- **Radia Agents** (`/admin/agents`, with the weekly reports: `docs/specs/radia-agents.md`) may send Claude's API only what its tools in `src/features/agents/tools.ts` give: counts, dates, anonymous IDs and Radia's own pull requests. Never names, emails, songs, comments, what people wrote in the feedback survey, or anything about an upcoming reveal. Its queries are limited in the database (`agent_query`), never only by its instructions. Admins' chats with it, their questions and their notes on a report's recommendations are sent as typed, so the pages ask them to leave out names. Chats are shared between admins, and it's never told who is asking or who wrote a note. Previews always give made-up replies, and only `src/features/agents/claude.ts` may call Claude.

## Tech stack

- **Supabase** (free tier) for login (email and password, or Google), the Postgres database with row-level security, file storage, the notification timer (Cron) and the notification keys (Vault).
- **Two Supabase projects.**
  - **Test:** used by `npm run dev`, the test scripts and every Vercel preview. Its keys are in `.env.development.local`.
  - **Live:** Production only. Its keys are in `.env.local` and Vercel.
- **The Spotify Web API** for search, artwork and "Open in Spotify". It's called only from the server (Client Credentials), and users never log into Spotify.
- **Apple's iTunes Search API, then Deezer's API,** for 30-second previews (Spotify no longer provides them), and for Apple Music and Deezer links.
- **All music calls go through one service** (`src/lib/music/`), so its providers can change without touching the rest of the app.
- **Web Push** (the `web-push` library) for notifications.
- **Vercel** (free Hobby plan, server code in Sydney via `vercel.json`), connected to the GitHub repo, which is **public** (Vercel's free plan only allows collaborators on public repositories), so never commit anything private.
  - Merging into `main` deploys the live site.
  - Every other branch gets a preview on the test project.
- **Database functions** make changes wherever the rules need it (sign-up connections, friend requests, groups).

## Where code lives

`src/` is organised by feature, so everything for one area sits in one folder.

- **`src/app/`** holds routes only: pages, layouts and API routes.
- **`src/features/<area>/`** holds everything for one area: its components, its logic and its server actions (`actions.ts`).
  - File names don't repeat the folder's name, so it's `features/posts/card.tsx`, not `post-card.tsx`.
- **`src/components/`** holds UI shared across areas only (cards, avatars, sheets, form parts, pull to refresh).
- **`src/lib/`** holds shared helpers that aren't UI, and the Supabase clients and types (`src/lib/supabase/`, `src/lib/database.types.ts`). `src/lib/db/` is a typed data layer (`getPick`, `listComments`, `callRpc`…): each function takes the client to use, so row-level security still applies, and throws `DbError` on errors.
- **`src/config.ts`** holds the app's settings, and **`src/proxy.ts`** runs before every request (Next.js needs it there).
- **`scripts/`** holds the Node scripts that run outside the app: `tests/` (by kind: `database/`, `logic/`, `notifications/`, `browser/`, `link-previews/`), `setup/` (one-off setup such as the owner account and notification keys), `maintenance/` (backfills for older picks), `lib/` (shared helpers), `gate/` (`npm run gate`, `red-check` and `lock-check`), `local-db/` (the Docker database `test:db` runs on), `test-server/` (the `radia-tests` MCP server Claude runs checks through) and `tdd/` (the state of `/feature` and `/refactor` runs).
- New code goes in the feature it belongs to. Move something to `components/` or `lib/` only once two or more areas use it.
- Some test scripts load `src` files directly in Node (`config.ts`, `reveal/weekly-time.ts`, `first-run/device.ts`, `lib/music/matching.ts`, `pick/album-colour.ts`). Those files must not import anything, and if you move one, update its path in `scripts/`.

## Pages

Bottom bar: music note → Feed, house → Home, planet → People (with a dot when a friend request is waiting). Your avatar in the top-right opens your profile.

1. **Login / Sign-up.**
   - "Continue with Google" (Google's own white button), then name, email and password, with a show/hide eye.
   - A new Google account confirms its name once, on `/welcome`.
   - "Forgot your password?" emails a reset link (email accounts only; setup in `docs/password-reset-email.md`).
   - Invite links show who invited you, and shared in a chat app they show a preview card naming them.
   - In an app's built-in browser (Instagram and the like), it says to open Radia in Safari or Chrome.
2. **Home.**
   - Its own header: the Midweek Mix CD on the left (rainbow and glowing while the mix is open, Tuesday to Friday; silver otherwise), "Radia" in the middle (tap it to go back to the top or refresh) and your photo on the right.
   - A retro SVG stereo with a live rose countdown to the reveal, how many of your friends have locked in, and your current pick. Tapping the oval opens the picker.
   - "Leave feedback" at the bottom (also beside the Feed's title), a small pill with a thin dusky red outline used for nothing else, until the account has sent some. It opens a five-question survey in a sheet, every question optional.
3. **Song picker.** Spotify search as you type, then a confirm screen with an optional caption (up to 150 characters). Explicit songs have a small "E" beside the title, here and on posts, as clean and explicit versions otherwise look the same.
4. **Feed.**
   - At the top, the Midweek Mix story bar: "Midweek Mix" with the prompt underneath, "Your mix" (pulsing while the mix is open and you haven't answered), then a CD for each of your people who has answered (rainbow until you've viewed it, then silver). It scrolls away with the Feed, and hides during the reveal animation and before the first prompt.
   - The latest revealed week, as compact, Instagram-style posts.
   - "People you might know" at the bottom (hidden while the reveal animation plays).
   - A notifications pill after every 5th post ("Never miss the reveal"), which opens the setup, on devices without notifications, until the account says "Don’t ask me again". "Already done" checks the device.
   - Likes, golden records, and comments in a slide-up sheet. "Meet the golden record" shows once per account over the Feed, then (for accounts from before 3 January 2027) a request for feedback, which comes back once the next week if they haven't sent any. The reveal waits for both.
   - A reveal animation on the first visit after a reveal.
   - Coming back from a post, a profile or Home returns to the same post.
5. **Post.** One pick on its own page, with its likes and comments.
6. **People.**
   - Friend requests, name search, "People you might know" (up to 5, with "Add friend" and ×; "Add friend" turns the row into a jade "Requested ✓", which swipes away to bring in the next of up to 5 spares, for this visit only), and your code (its QR code and link open in a sheet).
   - Your friends (a jade ring on each one who's locked in) and groups. Tapping a person opens their profile, and tapping a group opens its page.
   - Buttons to create or join a group and to add a friend.
7. **Group page.** "7/12 locked in" with a bar in the group's colour, members (a jade ring around the photo of each one who's picked), the invite code, the creator's controls and "Leave group".
8. **Profile.**
   - A grid of past picks, with a small gold record on each one that was given a golden record.
   - "✓ Friends" (which offers Remove friend) or "Add friend".
   - Settings and Log out on your own profile.
9. **Settings.** Photo, name, notification switches, "Set up this device", "Show the walkthrough", "Leave feedback" (always there), and log out.
10. **First-run setup.** On each device, a full-screen window on Home: (1) add Radia to the Home Screen, then (2) turn on notifications.
    - New accounts (from 1 January 2027) then get a four-card walkthrough, which can be skipped, and "Pick your first song" for the upcoming reveal, once per account.

**Visual style and the design skill** are in `.claude/rules/visual-style.md` and `.claude/rules/design-skill.md`. Read both before any task that touches how Radia looks. Never commit the design skill's folders (`.agents/` or `.claude/skills/design-taste-frontend/`), and if `skills-lock.json` changes in a branch that isn't about the skill, leave the change out.

## Working together

Several people work on Radia: the co-owners (Lewis, Ben and Sidd) and collaborators, each using Claude Code on their own computer. New collaborators start with `SETUP.md`, then `docs/development-process.md` (how a change gets from an idea to the live site, for people).

- **For each task:**
  1. pull the latest `main`;
  2. create a branch named `<name>/<task>` (for example `sam/most-liked-crown`);
  3. work there and push it, which makes a Vercel preview on the test project;
  4. open a pull request.
- **Merging.**
  - Merging into `main` deploys the live site.
  - The author merges their own pull request once its GitHub checks are green and the steps under "Before opening a pull request" are done.
  - Claude may merge, but only after asking the person it's working with each time (`.claude/settings.json`).
  - A pull request with a database migration is merged by a co-owner (Lewis, Ben or Sidd) (see "Database changes").
  - Never bypass the checks or deploy to Vercel directly.
  - Claude asks before a force push, a rebase or amending a commit (`.claude/settings.json`), on any branch.
- **Database changes.**
  - One person at a time, agreed in the group chat first.
  - Pull `main` before writing a migration, and apply it to the test project only.
  - A co-owner (Lewis, Ben or Sidd) applies it to the live database just before merging.
- **Before opening a pull request:**
  1. Run the gate (lint, types, unit and logic tests, build, lock check and audit), adding the database rules if the database changed. With a migration, also run them once on the shared test project (`db-shared`, or `npm run test:db -- --shared`).
     - Claude: `run_checks` with preset `gate`, or `gate-db`.
     - People: `npm run gate`, or `npm run gate -- --db`.
  2. Run the `code-reviewer` agent (`.claude/agents/code-review.md`) on the branch.
     - Pass it only the task description (in the requester's words), the branch name and its base (`main`).
     - Don't pass your implementation choices, file lists or test results: it must judge the work independently. It gets the results from the test server itself, which hands back what's already recorded for the same code.
  3. Fix what it finds and run it again, or say in the pull request why a finding was left.
  4. Mention its verdict, and the gate's run ID, in the pull request.
  - GitHub runs the same checks on every pull request (`.github/workflows/ci.yml`). They must be green before anyone merges. It doesn't run `test:db`, so that's still yours to run.
  - Its tests stay in `.review-tests/`, which Git ignores locally. They're only how it confirms findings: it reports vulnerabilities and defects, never suggestions for new tests.
- **Pull requests.**
  - Keep them small and focused on one area.
  - Explain in plain language what changed and how to try it.
- **Keeping up.** If `main` has moved on, update your branch from `main`, resolve any conflicts and run the gate again before merging.
- **Commits.** Commit after each working step, with a clear message.

### Test-first workflow (optional)

`/feature <description>` and `/refactor <description>` run a test-first pipeline:
1. A spec the user approves.
2. Tests written from it by the `test-writer` agent and checked by the `test-reviewer`.
3. The tests are **locked** before any code is written.
4. Code until the gate is green.
5. The `code-reviewer`, then a pull request.

Details are in `.claude/rules/test-first.md`.

- **Suggest it for complex tasks, and ask first.**
  - Complex means: several files or areas, database rules or privacy, notifications, the reveal timing, or a risky refactor.
  - Ask whether they'd like to use `/feature` or `/refactor`, and start it only if they say yes.
  - Questions and small fixes skip it.
- **Branches** are `<name>/feat-<slug>` and `<name>/refactor-<slug>`.
- **Locked tests are never edited.** If one looks wrong, stop and ask the user. A hook blocks edits, and `npm run lock-check` (in the gate and in CI) fails if they change.

## Who you're working with

- **Experience varies.** Each person's experience and preferences are in their git-ignored `CLAUDE.local.md`; follow it. If there isn't one, ask how much explanation they want, and suggest copying `CLAUDE.local.example.md`.
- **Ask first** before installing anything system-wide or creating accounts.

## Commands

People run these in a terminal. Claude runs the same checks through the `radia-tests` tools (`run_checks` presets `fast`, `gate`, `gate-db` and `no-build`; `red_check`; `run_script`), which record and reuse results.

```
npm run dev                          # http://localhost:3000, against the test project
DEV_REVEAL_EVERY_MINUTES=1 npm run dev   # a reveal every minute (Git Bash; dev only, never in production)
npm test                             # unit tests (no database or dev server needed)
npm run lint
npm run typecheck                    # TypeScript, without a full build
npx next build
npm run gate                         # every check above, as CI runs them (-- --fast, --no-build, --db)
npm run test:db                      # database rules, with temporary accounts, on a local database (needs Docker)
npm run test:db -- --shared          # the same on the shared test project: once before merging a migration
npm run db:local -- status           # the local database: status, stop or rebuild
npm run mix:test-prompt               # a Midweek Mix prompt open for 10 minutes, test project only (-- --minutes 3 --opens-in 2 --prompt "…")
npm run test:device | test:notifications | test:time | test:previews
npm run test:feed-position              # the Feed remembering your place, in a headless browser (needs npm run dev)
npm run test:link-previews [-- <preview address>]   # invite links' preview cards, logged out (dev server by default)
```

If a change doesn't show up in `npm run dev`, stop the server, delete `.next/dev` and start it again.

## Rules by area

These load automatically when you work on matching files. Read one directly if a task touches its area without touching its files yet.

| File | Covers |
|---|---|
| `.claude/rules/database.md` | Tables, row-level security details, writing and rolling out migrations |
| `.claude/rules/friends-and-groups.md` | Codes, requests, groups, the owner account, invite links, sign-up |
| `.claude/rules/home-and-picker.md` | The stereo countdown, the song picker, the music service (Spotify, iTunes, Deezer) |
| `.claude/rules/feed-and-posts.md` | The Feed, likes, golden records, comments, the slide-up sheet, the reveal |
| `.claude/rules/notifications.md` | The kinds, timing, Cron and Vault |
| `.claude/rules/first-run-setup.md` | The Home Screen and notifications setup on each device |
| `.claude/rules/visual-style.md` | Colours, fonts, shared looks and the festive looks |
| `.claude/rules/design-skill.md` | The `design-taste-frontend` skill: installing it, and what to take from it |
| `.claude/rules/phone-behaviour.md` | Picking up where you left off, the keyboard, gestures |
| `.claude/rules/test-first.md` | `/feature` and `/refactor`: the spec, the test lock, red-check and recovering a run |
| `.claude/rules/testing.md` | The test scripts |
| `.claude/rules/test-server.md` | The `radia-tests` MCP server: its tools, the fingerprint, how long results stay valid |
