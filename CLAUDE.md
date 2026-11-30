# Radia

Radia is a "song of the week" web app for groups of friends, a bit like BeReal for music.

- Each week, everyone picks one song.
- All picks are revealed at once, every Sunday at 1pm Brisbane time.
- They stay visible all week so people can talk about them.
- You only ever see the songs of your friends and the people in your groups.

The live site is https://radia-omega.vercel.app. Friends have used it since 26 November 2026.

Detailed rules for each area are in `.claude/rules/`. They load automatically when you work on matching files (see "Rules by area" below).

## Rules that always apply

- **Never commit or push to `main`.** Work on a `<name>/<task>` branch and open a pull request. Only Lewis merges.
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
- **Connections.** You're connected to someone if you're friends or share at least one group.
  - **Friends** are always mutual. You become friends by:
    - entering someone's personal code;
    - scanning their QR code or opening their `/add/CODE` link;
    - a friend request that's accepted (found by searching names on People).
  - **Groups** have their own invite code and `/join/CODE` link, and each gets its own colour. The creator can remove members and replace the code. A person can be in several groups.
  - **The owner account** (Lewis) is set in the one-row `app_settings` table. While its switch is on, every new account automatically becomes Lewis's friend.
- **Social.** Posts have likes and comments. Both follow the visibility rule, except that a post's owner sees every like on it.
- **Notifications.** Web Push notifications: the Sunday 10am reminder, the 1pm reveal, friend requests and accepted requests. Each kind has its own switch.
- **Phone-first.** Designed for a phone screen about 390px wide, and installable on the Home Screen like an app, with a first-run setup on each device. It should still look fine on desktop.

## Privacy and security

- **Visibility rule.** You can see someone's songs, profile, past picks, comments and likes only if you're connected to them. Row-level security enforces this.
- **Before the reveal,** nobody may read another person's pick.
- **Strangers** see only your name and current profile photo, through name search and friend requests. Anyone can find anyone by name, and there's no setting to hide.
- **Personal codes** can be read only by their owner.
- **Accounts are created only by the app's server.**
  - Supabase's public sign-up and email confirmation stay off.
  - There's one account per email address, and addresses aren't verified.
- **Logged out,** you can only open login, sign-up and the invite links.
- **Profile photos** are in a private bucket, served through `/api/avatars/…` so the storage rules apply.
- **Notification keys** live only in each Supabase project's Vault, never in the code.
- **When checking the live database,** print counts only. Never print anyone's email, or picks for a reveal that hasn't happened yet.
- **Test changes to the rules** with strangers, friends and group-mates. `npm run test:db` does this.
- **Previews are public** (Vercel's login is off), so treat anything on the test project as public too.

## Tech stack

- **The app:** Next.js 16 (App Router, Cache Components), React 19, TypeScript and Tailwind CSS 4.
- **Supabase** (free tier) for login (email and password), the Postgres database with row-level security, file storage, the notification timer (Cron) and the notification keys (Vault).
- **Two Supabase projects.**
  - **Test:** used by `npm run dev`, the test scripts and every Vercel preview. Its keys are in `.env.development.local`.
  - **Live:** Production only. Its keys are in `.env.local` and Vercel.
- **The Spotify Web API** for search, artwork and "Open in Spotify". It's called only from the server (Client Credentials), and users never log into Spotify.
- **Apple's iTunes Search API** for 30-second previews, because Spotify no longer provides them.
- **Web Push** (the `web-push` library) for notifications.
- **Vercel** (free Hobby plan, server code in Sydney via `vercel.json`), connected to the GitHub repo, which is **public** (Vercel's free plan only allows collaborators on public repositories), so never commit anything private.
  - Merging into `main` deploys the live site.
  - Every other branch gets a preview on the test project.
- **The database structure** is in `supabase/migrations/`, and `src/lib/database.types.ts` is generated from it.
- **Database functions** make changes wherever the rules need it (sign-up connections, friend requests, groups).

## Pages

Bottom bar: music note → Feed, house → Home, planet → People (with a dot when a friend request is waiting). Your avatar in the top-right opens your profile.

1. **Login / Sign-up.**
   - Name, email and password, with a show/hide eye.
   - Invite links show who invited you.
   - In an app's built-in browser (Instagram and the like), it says to open Radia in Safari or Chrome.
2. **Home.** A retro SVG stereo with a live red countdown to the reveal, and your current pick. Tapping the oval opens the picker.
3. **Song picker.** Spotify search as you type, then a confirm screen with an optional caption (up to 150 characters).
4. **Feed.**
   - The latest revealed week, as compact, Instagram-style posts.
   - Likes, and comments in a slide-up sheet.
   - A reveal animation on the first visit after a reveal.
5. **Post.** One pick on its own page, with its likes and comments.
6. **People.**
   - Friend requests, name search, and your code (its QR code and link open in a sheet).
   - Your friends and groups. Tapping a person opens their profile, and tapping a group opens its page.
   - Buttons to create or join a group and to add a friend.
7. **Group page.** Members, the invite code, the creator's controls and "Leave group".
8. **Profile.**
   - A grid of past picks.
   - "✓ Friends" (which offers Remove friend) or "Add friend".
   - Settings and Log out on your own profile.
9. **Settings.** Photo, name, notification switches, "Set up this device", and log out.
10. **First-run setup.** On each device, a full-screen window on Home: (1) add Radia to the Home Screen, then (2) turn on notifications.

**Visual style.** Lewis has older designs for reference; ask him for images if you need them.

- A purple palette: deep violet backgrounds, lilac accents and white text.
- Red countdown digits and rounded cards.
- Playful but uncluttered.
- Animations respect "reduce motion".
- "Are you sure?" is always Radia's own slide-up sheet (`src/components/confirm-sheet.tsx`), never a browser pop-up.

## Working together

Three people work on Radia: Lewis (the owner) and two collaborators, each using Claude Code on their own computer. New collaborators start with `SETUP.md`.

- **For each task:**
  1. pull the latest `main`;
  2. create a branch named `<name>/<task>` (for example `sam/most-liked-crown`);
  3. work there and push it, which makes a Vercel preview on the test project;
  4. open a pull request.
- **Merging.**
  - Only Lewis merges, and GitHub enforces it. Merging deploys the live site.
  - After merging, Lewis's Claude Code runs `npm run test:browser -- --live`, confirms the live data is unchanged (counts only) and updates "Current status".
  - Never try to merge, bypass the rules or deploy to Vercel.
- **Database changes.**
  - One person at a time, agreed in the group chat first.
  - Pull `main` before writing a migration, and apply it to the test project only.
  - Lewis's Claude Code applies it to the live database just before merging.
- **Before opening a pull request:**
  1. Run `npm run lint`, `npx next build`, `npm run test:db` (if the database changed) and `npm run test:browser`.
  2. Run the `code-reviewer` agent (`.claude/agents/code-review.md`) on the branch.
     - Pass it only the task description (in the requester's words), the branch name and its base (`main`).
     - Don't pass your implementation choices, file lists or test results: it must judge the work independently.
  3. Fix what it finds and run it again, or say in the pull request why a finding was left.
  4. Mention its verdict in the pull request.
  - Its tests stay in `.review-tests/`, which Git ignores locally. Add any it marks "worth keeping" to `scripts/` only if the person you're working with agrees.
- **Pull requests.**
  - Keep them small and focused on one area.
  - Explain in plain language what changed and how Lewis can try it.
- **Keeping up.** If `main` has moved on, update your branch from `main` and resolve any conflicts before asking for a merge.
- **CLAUDE.md.** Don't edit "Current status" in feature branches. Describe the change in the pull request, and Lewis's Claude Code updates the status after merging.
- **Commits.** Commit after each working step, with a clear message.

## Who you're working with

- **Experience varies.** Each person's experience and preferences are in their git-ignored `CLAUDE.local.md`; follow it. If there isn't one, ask how much explanation they want, and suggest copying `CLAUDE.local.example.md`.
- **Ask first** before installing anything system-wide or creating accounts.
- **Changes reach the live site** only after Lewis has checked them in a preview, unless he says otherwise for that change.

## Commands

```
npm run dev                          # http://localhost:3000, against the test project
DEV_REVEAL_EVERY_MINUTES=1 npm run dev   # a reveal every minute (Git Bash; dev only, never in production)
npm run lint
npx next build
npm run test:db                      # database rules, with temporary accounts
npm run test:browser                 # headless Edge walk-throughs; needs `npm run dev` running
npm run test:browser -- feed-flow    # just one walk-through
npm run test:device | test:notifications | test:time | test:previews
```

If a change doesn't show up in `npm run dev`, stop the server, delete `.next/dev` and start it again.

## Current status (30 November 2026)

- **Done.** Everything is built and live:
  - sign-up, picks, the Feed, profiles and comments;
  - friends, groups and friend requests;
  - notifications;
  - open sign-up;
  - the first-run setup;
  - the Instagram-style Feed redesign, with likes.
- **In progress.** Nothing.
- **Ideas, not yet agreed:**
  - a "most liked song of the week" crown;
  - sign-up and friend-request limits against spam;
  - confirming email addresses, which would need an email service.
- **Out of scope:**
  - following;
  - group chat or messaging;
  - native iOS or Android apps;
  - the BeReal "post to see" rule;
  - Spotify user login;
  - a setting to hide from search.
- **Known issues to keep in mind:**
  - **Spam.** There are no limits on sign-ups or friend requests yet. While the owner switch is on, strangers' new accounts become Lewis's friend too.
  - **Testing the reveal.** The countdown reaching zero can only be tried locally in test mode, because previews are production builds.
  - **iOS.** It can reset the Home Screen app in the background ([WebKit 259492](https://bugs.webkit.org/show_bug.cgi?id=259492)), so Radia puts you back where you were. Safari can't tell when Radia is on the Home Screen.
  - **Demo data.** The test project has demo accounts ("Sam (demo)" and others) and a "Radia Demo" group, so test accounts have a Feed.
- **Loose ends:**
  - `INVITE_CODE` is still in Lewis's `.env.local`, but nothing reads it, so it can be deleted.
  - The merged branches `preview-fallback`, `reveal-animations` and `song-previews` could be deleted.
  - `README.md` is still the default one from creating the app.
  - Google sign-in was skipped (Lewis decided on 27 November 2026), and the crown is an idea for later, not to build yet (29 November 2026).
- **History.** Stage-by-stage history is in the Git log.

## Rules by area

These load automatically when you work on matching files. Read one directly if a task touches its area without touching its files yet.

| File | Covers |
|---|---|
| `.claude/rules/database.md` | Tables, row-level security details, writing and rolling out migrations |
| `.claude/rules/friends-and-groups.md` | Codes, requests, groups, the owner account, invite links, sign-up |
| `.claude/rules/home-and-picker.md` | The stereo countdown, the song picker, Spotify and iTunes |
| `.claude/rules/feed-and-posts.md` | The Feed, likes, comments, the slide-up sheet, the reveal |
| `.claude/rules/notifications.md` | The four kinds, timing, Cron and Vault |
| `.claude/rules/first-run-setup.md` | The Home Screen and notifications setup on each device |
| `.claude/rules/phone-behaviour.md` | Picking up where you left off, the keyboard, gestures |
| `.claude/rules/testing.md` | The test scripts and browser walk-throughs |
