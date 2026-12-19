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
  - Ask for a fresh run only with a reason, such as a database check that failed oddly.
  - If the tools aren't there, tell the person and fall back to npm.
  - Details: `.claude/rules/test-server.md`.
- **Test project only.** Collaborators use the test Supabase project (`.env.development.local`). Never use live keys, `--live` commands or the live database.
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
- **Social.** Posts have likes and comments. Both follow the visibility rule, except that a post's owner sees every like on it.
- **Notifications.** Web Push notifications: the Sunday 10am reminder, the 1pm reveal, friend requests, accepted requests and comments on your song. Each kind has its own switch.
- **Phone-first.** Designed for a phone screen about 390px wide, and installable on the Home Screen like an app, with a first-run setup on each device. It should still look fine on desktop.

## Privacy and security

- **Visibility rule.** You can see someone's songs, profile, past picks, comments, likes and streak only if you're connected to them. Row-level security enforces this.
- **Before the reveal,** nobody may read another person's pick.
  - **The one exception is "locked in":** your friends and group-mates can see whether you've picked for the upcoming reveal (yes or no only), never which song.
  - Only two database functions give this out: `group_lock_ins` (for groups you're in) and `friend_lock_ins` (for your own friends). The picks table's own rules are unchanged.
  - Strangers can't see even that.
- **Spotify connections** (`spotify_connections`) and whether someone has connected are visible to nobody but the server. You see your own through `my_spotify_status()`. The one exception is the admin centre's total, `admin_spotify_connections()`: a count only, never who.
- **Spotify listening** (saved plays, `spotify_plays`) and where a pick's song was chosen from (`song_choices`) are server-only too, and never shown to anyone else. A person's saved plays are kept 7 days and go when their connection does. The admin centre sees counts only.
- **Saving the week to Spotify** ("Turn into a playlist") reads the picks and your likes with the person's own login, so only songs they can already see are listed and go to their Spotify, and sends only song IDs, the name they chose and their cover (never who picked what, captions or likes). Playlists are always public (Ben, 19 December 2026): Spotify's API can't make a truly private one, as `public: false` only keeps it off their profile, so there's no private option, and the sheet says the playlist will be public. The log of saves (`spotify_week_saves`) is server-only, as is the unused `spotify_week_playlists` (from the earlier "one playlist per week" saving).
- **Strangers** see only your name and current profile photo, through name search and friend requests. Anyone can find anyone by name, and there's no setting to hide.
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
- **The admin centre** (`/admin`) opens only for accounts in the `admins` table, and shows "not found" to everyone else. Admins see names, counts and timings, never email addresses, songs or anyone's upcoming pick. Visits and timings are written only for the caller, and nobody reads them directly, their own included. The plan is `docs/specs/admin-centre.md`.

## Tech stack

- **The app:** Next.js 16 (App Router, Cache Components), React 19, TypeScript and Tailwind CSS 4.
- **Supabase** (free tier) for login (email and password, or Google), the Postgres database with row-level security, file storage, the notification timer (Cron) and the notification keys (Vault).
- **Two Supabase projects.**
  - **Test:** used by `npm run dev`, the test scripts and every Vercel preview. Its keys are in `.env.development.local`.
  - **Live:** Production only. Its keys are in `.env.local` and Vercel.
- **The Spotify Web API** for search, artwork and "Open in Spotify". It's called only from the server, and only ever with the person's own Spotify connection (`src/features/spotify/lookups.ts`). Radia has no Spotify keys of its own for search (removed 19 December 2026, Ben), so someone not connected is asked to connect before they can search or pick, and with `SPOTIFY_OAUTH_ENABLED` off nobody can.
- **Connecting your own Spotify account** (optional, December 2026). People can link their Radia account to their Spotify account with Spotify's login (Authorization Code flow), so later features can use their listening and make playlists. It's behind a switch, `SPOTIFY_OAUTH_ENABLED` (off on the live site until Spotify approves the app: its Personal tier allows only 5 named Spotify users). The tokens are stored encrypted in `spotify_connections`, which only the server's secret key can read. Spotify's refresh tokens expire 6 months after someone connects, after which they're asked again. Details are in `.claude/rules/home-and-picker.md` ("Connecting Spotify").
- **Apple's iTunes Search API, then Deezer's API,** for 30-second previews (Spotify no longer provides them), and for Apple Music and Deezer links.
- **All music calls go through one service** (`src/lib/music/`), so its providers can change without touching the rest of the app.
- **Web Push** (the `web-push` library) for notifications.
- **Vercel** (free Hobby plan, server code in Sydney via `vercel.json`), connected to the GitHub repo, which is **public** (Vercel's free plan only allows collaborators on public repositories), so never commit anything private.
  - Merging into `main` deploys the live site.
  - Every other branch gets a preview on the test project.
- **The database structure** is in `supabase/migrations/`, and `src/lib/database.types.ts` is generated from it.
- **Database functions** make changes wherever the rules need it (sign-up connections, friend requests, groups).

## Where code lives

`src/` is organised by feature, so everything for one area sits in one folder.

- **`src/app/`** holds routes only: pages, layouts and API routes.
- **`src/features/<area>/`** holds everything for one area: its components, its logic and its server actions (`actions.ts`).
  - The areas are `auth`, `navigation`, `stereo`, `reveal`, `pick`, `posts`, `streaks`, `people`, `codes`, `first-friends`, `notifications`, `first-run`, `settings`, `mix` (the Midweek Mix), `suggestions` (friend suggestions), `analytics` (recording visits and timings) and `admin` (the admin centre).
  - File names don't repeat the folder's name, so it's `features/posts/card.tsx`, not `post-card.tsx`.
- **`src/components/`** holds UI shared across areas only (cards, avatars, sheets, form parts, pull to refresh).
- **`src/lib/`** holds shared helpers that aren't UI, and the Supabase clients and types (`src/lib/supabase/`, `src/lib/database.types.ts`). `src/lib/db/` is a typed data layer (`getPick`, `listComments`, `callRpc`…): each function takes the client to use, so row-level security still applies, and throws `DbError` on errors.
- **`src/config.ts`** holds the app's settings, and **`src/proxy.ts`** runs before every request (Next.js needs it there).
- **`scripts/`** holds the Node scripts that run outside the app: `tests/` (by kind: `database/`, `logic/`, `notifications/`, `browser/`, `link-previews/`), `setup/` (one-off setup such as the owner account and notification keys), `maintenance/` (backfills for older picks), `lib/` (shared helpers), `gate/` (`npm run gate`, `red-check` and `lock-check`), `test-server/` (the `radia-tests` MCP server Claude runs checks through) and `tdd/` (the state of `/feature` and `/refactor` runs).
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
   - Its own header: the Midweek Mix CD on the left (rainbow and glowing while the mix is open, Tuesday to Thursday; silver otherwise), "Radia" in the middle (tap it to go back to the top or refresh) and your photo on the right.
   - A retro SVG stereo with a live rose countdown to the reveal, how many of your friends have locked in, and your current pick. Tapping the oval opens the picker.
3. **Song picker.** Spotify search as you type, then a confirm screen with an optional caption (up to 150 characters). Explicit songs have a small "E" beside the title, here and on posts, as clean and explicit versions otherwise look the same. For people who've connected Spotify, the empty search shows their 3 most played songs of the last 7 days (with play counts) and their playlists to choose from (the Midweek Mix's search too).
4. **Feed.**
   - At the top, the Midweek Mix story bar: "Midweek Mix" with the prompt underneath, "Your mix" (pulsing while the mix is open and you haven't answered), then a CD for each of your people who has answered (rainbow until you've viewed it, then silver). It scrolls away with the Feed, and hides during the reveal animation and before the first prompt.
   - The latest revealed week, as compact, Instagram-style posts.
   - "People you might know" at the bottom (hidden while the reveal animation plays).
   - Likes, and comments in a slide-up sheet.
   - For people who've connected Spotify, "Turn into a playlist" (with Spotify's logo, right of "This week's picks") opens a sheet in two stages: the playlist's name and its cover (Radia's logo unless they choose another image), then which of the week's songs go in (all ticked to start, a heart on the ones you liked, and "Liked only"). Each run makes a new public playlist in their Spotify. Each group's page has one for that group's picks.
   - A reveal animation on the first visit after a reveal.
   - Coming back from a post, a profile or Home returns to the same post.
5. **Post.** One pick on its own page, with its likes and comments.
6. **People.**
   - Friend requests, name search, "People you might know" (up to 5, with "Add friend" and ×; "Add friend" turns the row into a jade "Requested ✓", which swipes away to bring in the next of up to 5 spares, for this visit only), and your code (its QR code and link open in a sheet).
   - Your friends (a jade ring on each one who's locked in) and groups. Tapping a person opens their profile, and tapping a group opens its page.
   - Buttons to create or join a group and to add a friend, and one for Settings beside them.
7. **Group page.** "7/12 locked in" with a bar in the group's colour, members (a jade ring around the photo of each one who's picked), the invite code, the creator's controls and "Leave group".
8. **Profile.**
   - A grid of past picks.
   - "✓ Friends" (which offers Remove friend) or "Add friend".
   - Settings and Log out on your own profile.
9. **Settings.** Photo, name, notification switches, "Set up this device", and log out.
10. **First-run setup.** On each device, a full-screen window on Home: (1) add Radia to the Home Screen, then (2) turn on notifications.

**Visual style.**

"Mauve dusk" (December 2026). The full spec is `docs/design/mauve-dusk-design.md`, and the stereo drawing is `docs/design/stereo-option-d.svg` (the bigger countdown, December 2026).

- **Colours** are tokens in `src/app/globals.css` (`bg`, `surface`, `line`, `text-muted`, `lilac`, `rose`…). Use the names, never raw hex, outside the stereo drawing.
  - Near-black plum backgrounds, with a "dusk sky" gradient (`bg-sky`) behind Home and profiles.
  - **Lilac means "do something":** primary buttons, play buttons, links, the active tab, the dial needle and the small caps labels.
  - **Rose means "people and urgency":** streaks, the friend-request dot, your own avatar, the countdown digits and the last seconds before the reveal.
  - **Jade (`#5FD3A0`) means "locked in":** the ring around friends and group members who've picked, and the number in Home's "X of your friends have locked in" line. Its one other job (Ben, 14 December 2026) is the "Requested ✓" or "Friends ✓" on a "People you might know" row after "Add friend".
  - Keep the jobs apart. Group colours are soft tones that sit with the palette.
- **Fonts:** Outfit for everything, Damion for the "Radia" name, Share Tech Mono for the countdown and codes, Barlow Condensed only for the printing on the stereo, Permanent Marker only for the words "Midweek Mix", and Bebas Neue only for the notifications setup headline.
- **Shared looks:** `PRIMARY_BUTTON` (one lilac pill per screen), `SECONDARY_BUTTON` and `CAPS_LABEL` in `src/components/buttons.ts`; cards (`src/components/card.tsx`) are rounded 18px on `surface` with a `line` border.
- Playful but uncluttered, with text contrast of at least 4.5:1 and touch targets of at least 44px.
- Animations respect "reduce motion".
- "Are you sure?" is always Radia's own slide-up sheet (`src/components/confirm-sheet.tsx`), never a browser pop-up.

**The design skill (`design-taste-frontend`).**

A third-party skill (tasteskill, from the `Leonxlnx/taste-skill` GitHub repo) that each person installs on their own computer. It isn't in the repo. Only `skills-lock.json` is committed, and it pins the version everyone installs. The `skills` tool keeps the real copy in `.agents/skills/design-taste-frontend/` and links (or copies) it into `.claude/skills/design-taste-frontend/`, and Git ignores both.

- **If it isn't installed** (there's no `.claude/skills/design-taste-frontend/SKILL.md`) and a task touches how Radia looks, tell the person and offer to install it before starting. Install it only once they say yes:
  - run `npx skills@1.10.1 install --agent claude-code --frozen-lockfile` in the project folder. It installs the version pinned in `skills-lock.json`, for this project only, and fails rather than change the lock. (The tool's own version is pinned too, as older ones read the lock differently.)
  - Don't use `npx skills add`. It fetches the latest version and rewrites `skills-lock.json`, so people end up on different versions. Updating the pinned version is its own small pull request (`npx skills update`).
  - It needs Node 22+ and Chrome or Edge, which `SETUP.md` already covers. Restart Claude Code afterwards so the skill loads.
- **Never commit the skill's folders** (`.agents/` or `.claude/skills/design-taste-frontend/`), even if Git shows them. They're 39 MB of someone else's code with no licence file, and the repo is public. If `skills-lock.json` changes in a branch that isn't about the skill, leave the change out.

The skill is for taste: spotting screens that look generic or "AI-made", plainer copy, and quiet micro-interactions. It was written for marketing websites, so in Radia it ranks below this file and `docs/design/mauve-dusk-design.md`. Where they disagree, Radia wins.

- **Use it** to review, polish or restyle a screen, or to build a page that really is a website (a landing page for Radia, say).
- **Take from it:** its eye for generic layouts and copy, hover and press states (a 2px lift, a button that presses), and one entrance animation where a screen deserves it.
- **Never take from it** into the app:
  - its palettes, fonts, `system.css`, `system.js` or `starter.html` (use the Mauve dusk tokens, fonts and shared looks above);
  - stock photographs, shader effects or 3D scenes (Radia's pictures are album art and profile photos);
  - its 1440px "one section per screen" layouts (Radia is a phone app, about 390px wide);
  - its `page-type` and `site-kind` meta tags.
- **Keep Radia's rules:** existing copy stays unless someone asks to change it, new text is British English, every animation respects "reduce motion", and features and behaviour don't change in a visual task.
- **Its checker and finish gate** are for standalone pages. Don't start a build of the app with it (its `.taste-skill/` folder is ignored by Git). `npm run gate` and the `code-reviewer` stay the checks for app changes.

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
  1. Run the gate (lint, types, unit and logic tests, build, lock check and audit), adding the database rules if the database changed.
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
npm run test:db                      # database rules, with temporary accounts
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
| `.claude/rules/feed-and-posts.md` | The Feed, likes, comments, the slide-up sheet, the reveal |
| `.claude/rules/notifications.md` | The five kinds, timing, Cron and Vault |
| `.claude/rules/first-run-setup.md` | The Home Screen and notifications setup on each device |
| `.claude/rules/phone-behaviour.md` | Picking up where you left off, the keyboard, gestures |
| `.claude/rules/test-first.md` | `/feature` and `/refactor`: the spec, the test lock, red-check and recovering a run |
| `.claude/rules/testing.md` | The test scripts |
| `.claude/rules/test-server.md` | The `radia-tests` MCP server: its tools, the fingerprint, how long results stay valid |
