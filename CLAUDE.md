# Radia: project brief

Radia is a "song of the week" web app for groups of friends. Each week, everyone picks one song. All picks are revealed at the same time every Sunday at 1pm Brisbane time, and they stay visible all week so people can talk about them. You only ever see the songs of your friends and the people in your groups. Think BeReal, but for music.

The live site is https://radia-omega.vercel.app. Friends have been using it since 26 November 2026.

## Working together

Everyone's Claude Code (the co-owners' and the collaborators') must follow these rules. New collaborators start with `SETUP.md`.

- **Who.** Each person uses Claude Code on their own computer.
  - **Co-owners: Lewis, Ben and Sidd** (GitHub: Benbalth04 and SiddNairr), with equal rights. Any of them can merge any pull request, and any of them can apply database changes to the live database (see "Database changes"). None of them needs another's approval.
  - **Collaborators:** anyone else. They follow the collaborator rules below, and use the test database only.
- **Branches and pull requests.**
  - Never commit or push to `main`. Everyone, co-owners included, works through pull requests, so every change gets a preview and a record.
  - For each task: pull the latest `main`, create a new branch named `<name>/<task>` (for example `sam/most-liked-crown`), work there, push it, and open a pull request when it's done.
  - Pushing a branch makes a Vercel preview of it, which uses the test database.
  - GitHub deletes the branch once its pull request is merged (since 1 December 2026), so start each new task from a fresh branch.
- **Merging.** Merging into `main` deploys the live site straight away.
  - Anyone may merge their own pull request once `npm run lint`, `npx next build` and the tests pass (see "Pull requests"). A pull request that changes the database is the exception for collaborators: a co-owner merges it.
  - Tell the group chat before merging anything big.
  - After merging, give Vercel a minute or two, check the live site works (open https://radia-omega.vercel.app, log in with your own account and try what changed), and post a one-line summary in the group chat.
  - Never bypass the rules, and never deploy to Vercel directly.
- **The test project comes first.**
  - Collaborators use the test Supabase project only (`.env.development.local`). They never use live keys, `--live` commands, or the live database.
  - Co-owners work on the test project too. They use the live database only to apply a migration that has passed on test, and for the checks after merging (`-- --live`).
  - Without `.env.development.local`, `npm run dev` and the test scripts stop, rather than fall back to the live settings (`scripts/env-files.mjs`).
- **Database changes.**
  - One person at a time, agreed in the group chat first.
  - Pull `main` before writing a migration, so you have everyone's latest migrations.
  - Always apply it to the test project first, and run the checks there (`npm run test:db` and the others).
  - Only after they pass on test does a co-owner's Claude Code apply it to the live database, just before merging. Collaborators never apply migrations to live.
- **Pull requests.**
  - Keep them small and focused on one area.
  - Before opening one, run `npm run lint`, `npx next build`, `npm run test:db` (if the database changed) and `npm run test:browser`.
  - In the pull request, explain in plain language what changed and how to try it.
- **Keeping up.** If `main` has moved on, update your branch from `main` and resolve any conflicts on your branch before merging.
- **CLAUDE.md.** Don't rewrite the "Current status" section in feature branches. Describe the change in the pull request, and a co-owner's Claude Code updates the status from the merged pull requests. This avoids clashes in CLAUDE.md.
- **Secrets.** Never commit `.env` files or print keys. Only the co-owners have the live settings (`.env.local`), and they share them only privately.
- **Live commands ask first.** The shared `.claude/settings.json` makes everyone's Claude Code ask its person before:
  - Vercel and Supabase CLI commands;
  - anything with `--live`;
  - `npm run owner`, `npm run notifications:setup`, `npm run previews:backfill` and `npm run colours:backfill`;
  - merging a pull request, which deploys the live site.

  Don't remove these rules. Personal settings go in `.claude/settings.local.json`, which Git ignores; it can add rules but can't switch these off.
- **Who you're explaining to.** The "Who you're working with" section describes Lewis. Ben, Sidd and the collaborators may have more coding experience, so adjust explanations to the person you're working with.

## Current status (1 December 2026)

All eight stages, the Feed redesign and the four improvements Lewis asked for on 1 December 2026 are built and live. Nothing is in progress.

### Built and live

- **Stage 0, setup.**
  1. Git and Node.js.
  2. The Next.js app, in a private GitHub repo.
  3. A Supabase project and a Spotify developer app.
  4. The Spotify test: Client Credentials search was confirmed on 26 November 2026.
- **Stage 1, the core loop.**
  1. Sign-up, log-in and log-out.
  2. The database tables and row-level security.
  3. The Home stereo countdown.
  4. The song picker: search, choose, caption, save and edit.
  5. The Feed of the latest revealed week.
  6. People and profiles with past picks.
  7. Deployed to Vercel.
  - A test mode, for development only, makes reveals come round every few minutes (see "Development and testing").
- **Stage 2, social.**
  1. Comments on posts.
  2. Profile photos.
- **Stage 3, friends and groups** (live since 27 November 2026).
  1. The show/hide password eye.
  2. Personal codes, friendships, groups and the owner setting, with the visibility rules in the database.
  3. The `/add/CODE` and `/join/CODE` links, and automatic friending of the owner.
  4. The People page, group pages, unfriending and leaving groups.
  5. Coloured group tags on the Feed.
- **Stage 4, polish.**
  1. 30-second song previews, from Apple's iTunes Search API.
  2. Installable on a phone's Home Screen, opening full-screen like an app.
  3. Google sign-in was skipped (Lewis decided on 27 November 2026).
  4. Animations on the stereo countdown and the reveal.
- **Stage 5, finding friends by name** (live since 27 November 2026).
  1. Name search on People, with an "Add friend" button.
  2. "Add friend" on group-mates' profiles.
  3. Friend requests with Accept and Decline, and a dot on the planet icon.
- **Stage 6, notifications** (live since 27 November 2026): the Sunday reminder, the reveal, friend requests and accepted requests, each with its own switch. Lewis said to put this stage live without checking it first.
- **Stage 7, open sign-up** (live since 27 November 2026):
  - no code is needed;
  - there's still one account per email address;
  - invite links still connect people.
- **Stage 8, first-run setup** (live since 28 November 2026). A short setup on each device: (1) add Radia to the Home Screen, then (2) turn on notifications (see "Pages"). It's built on Stage 4's Home Screen support and Stage 6's notifications, with no database changes. Lewis approved putting it live overnight without checking it first, as long as every check passed.
- **The Feed redesign** (live since 29 November 2026). Lewis asked for the app to feel smooth, like Instagram. It was built in stages:
  1. compact, Instagram-style posts (see "Pages", Feed);
  2. likes, with the `likes` table (see "Data");
  3. comments in a slide-up sheet over the Feed;
  4. coming back from Spotify: the Home Screen app picks up where you left off (see "On a phone");
  5. a wider check of how the app feels on a phone, with small fixes (see "On a phone"), then three bigger changes Lewis approved:
     - your code, and a group's invite code, open in the slide-up sheet from a compact row;
     - Radia's own slide-up "Are you sure?" replaces the browser's pop-ups;
     - a friend's profile has "✓ Friends", which offers "Remove friend".
  - Lewis tried stages 1–5 in the preview and asked for one change: make captions and comments easier to tell apart. Captions are now white and a little larger; comments are smaller and muted.
  - He approved putting everything live, including the bigger changes, without previewing them.
  - It went live in three steps:
    1. a code change that names each post's author link (`profiles!picks_user_id_fkey`), which works with or without the likes table;
    2. the likes migration on the live project;
    3. the rest.
  - The order mattered: the `likes` table also links posts and people, so Supabase refuses a request that doesn't say which link it means.
- **Pull to refresh** (live since 1 December 2026) on the Feed, People and profiles (see "On a phone").
- **Album-colour tints** (live since 2 December 2026): each Feed post is tinted with a dark version of its cover's main colour (see "Pages", Feed). The `album_colour` column went to the live database just before merging, and older picks were filled in with `npm run colours:backfill -- --live`.
- **Streaks** (live since 2 December 2026): a small pink flame with the number of revealed weeks in a row someone has picked, next to their name on Feed posts and their profile (see "How the week works"). The `pick_streaks` database function went to the live database just before merging.
- **"Add your first friends"** (live since 2 December 2026): a card on the Feed and Home for someone with no connections apart from the owner account (see "Pages", item 11).
- The four improvements above were Lewis's request of 1 December 2026: one pull request each, in order, merged once every check passed, with a screenshot to Lewis before the visual ones. The streaks pull request also fixed picking up where you left off (see "On a phone").

### Changed from the original brief

- **Sign-up.**
  - It began with one shared invite code (`INVITE_CODE`).
  - Stage 3 replaced that with personal and group codes, so the code decided who you were connected to.
  - Stage 7 removed codes from sign-up altogether.
- **Who sees what.** At first everyone saw everyone. Since Stage 3 you only see friends and group-mates, and the database enforces it.
- **Friend requests.** Stage 3 had none: a code makes friends straight away, and it still does. Stage 5 added name search and requests.
- **The owner account.**
  - When Stage 3 went live, everyone already signed up became Lewis's friend, and everyone who has signed up since has too.
  - The setting is in the database (`app_settings`), not in a code file.
- **Comments.** You only see comments from people you're connected to.
- **Groups.**
  - The creator can also remove members.
  - If the creator leaves, the longest-standing member takes over.
  - A group is deleted when its last member leaves.
- **Personal codes.** Anyone can replace their own code.
- **Invite links while logged in.** The `/add/` and `/join/` pages ask for one confirming tap.
- **Lewis's additions.** Profiles have a "← Back" link. Home has the lines "What’s your song of the week?" and "pick a songgg, any songgg".
- **Song previews.** They come from iTunes, because Spotify no longer provides them. Search, artwork and "Open in Spotify" still use Spotify.
- **Two Supabase projects,** test and live, since 26 November 2026, so testing never touches friends' data.
- **Who works on it.**
  - Since 30 November 2026, the GitHub repo is public, and every change goes through a pull request.
  - Lewis and Ben are co-owners with equal rights, and Sidd joined them on 1 December 2026. Other collaborators work on the test database (see "Working together").
  - Without the test settings file, the scripts and `npm run dev` stop rather than use the live database.
  - Live commands always ask first (`.claude/settings.json`).
- **Hosting.** Vercel's free (Hobby) plan, with the server code in Sydney (`vercel.json`). Merging a pull request into `main` puts it live automatically.
- **Notifications.**
  - They use a timer in the database (Supabase Cron), because Vercel's free timers can run up to an hour late.
  - Their keys are kept in Supabase Vault.

### In progress and next

- Nothing is in progress, and no next stage has been agreed.
- Ideas raised with Lewis but not decided:
  - "Most liked song of the week", for example a small crown on the post with the most likes (Lewis, 29 November 2026: an idea for later, not to build yet);
  - sign-up and friend-request limits, to keep spam out (Lewis, 30 November 2026);
  - confirming email addresses. That would need an email service, because Supabase's free sender only sends 2 emails an hour.

### Known issues and loose ends

- **Spam.** There are no limits on sign-ups or friend requests yet (see the ideas list).
- **Strangers and the owner.** While the owner switch is on, every new account becomes Lewis's friend, including strangers' accounts.
- **Demo data.** The test project still has demo accounts ("Sam (demo)", "Alex (demo)", "Jordan (demo)", "Riley (demo)" and "Casey (demo)") and the "Radia Demo" group. On 29 November 2026 the demo accounts got songs for that week's reveal, with a few likes and comments, so Lewis's test account ("lmx") has a Feed to try in the preview.
- **Previews.** Since 30 November 2026:
  - every preview (any branch except `main`) uses the test Supabase project and the "Radia Test" Spotify app;
  - only Production has live values;
  - previews are public (Vercel's login is off), so treat anything on the test project as public too.
- **Testing the reveal.** The countdown reaching zero can only be tried locally, in test mode, because previews are production builds without it.
- **The first-run setup on real phones.**
  - It was tested by pretending to be iPhones, Android phones and in-app browsers inside a desktop browser. Lewis's iPhone is its first real test.
  - Safari can't tell when Radia is already on the Home Screen, so its "I’ve added it" button marks it done in that browser.
- **The Feed redesign on real phones.**
  - Lewis tried stages 1–5 on his iPhone in the preview.
  - Picking up where you left off after Spotify only works in the Home Screen app, so it could only be tried on the live site. It was tested in a desktop browser pretending to be the Home Screen app.
  - The three bigger changes went live without a preview.
- **Coming back from Spotify.** iOS can close or reset a Home Screen app in the background. There's an open WebKit bug ([259492](https://bugs.webkit.org/show_bug.cgi?id=259492)) where one resets after an external link that redirects. Radia can't stop that, so it puts you back where you were instead (see "On a phone").
- **Pre-approved commands.** Lewis's `.claude/settings.local.json` is on his computer only, not in Git. Since 29 November 2026 it pre-approves only local things: lint, the build, the test scripts, the dev server, Git's status, diff, log, add and commit. Pushing to `main`, Vercel, the Supabase CLI and anything with `--live` always ask him first. Since 30 November 2026, the shared `.claude/settings.json` makes everyone's Claude Code ask before live commands and merging.

## Who you're working with

- Lewis, a co-owner with Ben and Sidd, has minimal coding experience. You (Claude Code) are leading the build.
- Explain what you're doing in plain language, briefly. Avoid jargon, or explain it in one line when it's unavoidable.
- Work in small steps. After each step that changes something visible, start the app and tell Lewis exactly what to open and what he should see.
- Ask before installing anything system-wide or creating accounts. When Lewis needs to do something himself (signing up for a service, copying a key), give numbered click-by-click steps.
- Commit to Git after each working step, with a clear message. Push to GitHub at the end of each stage, or when Lewis asks.
- Lewis's own changes reach the live site only after he has checked them on the test version, unless he says otherwise for that change. Ben, Sidd and the collaborators merge their own pull requests (see "Working together").
- Lewis is on Windows and uses VS Code.
- Use British English in all text the app shows to users.

## Tech stack

- **Next.js 16** (App Router, with Cache Components), **React 19**, **TypeScript** and **Tailwind CSS 4**.
- **Supabase** (free tier) for:
  - login (email and password);
  - the database;
  - file storage (profile photos);
  - the notification timer (Supabase Cron);
  - the notification keys (Vault).
- **Two Supabase projects.**
  - **Test** is used by `npm run dev`, the test scripts and every preview. Its keys are in `.env.development.local`.
  - **Live** runs the real site. Its keys are in `.env.local` (the co-owners only) and in Vercel.
  - Database changes go to test first. They reach live only after they've passed there.
  - The live database holds real people's accounts and picks. Never delete them when changing the database.
- **Spotify Web API** for song search and album artwork, called only from the server using the Client Credentials flow. Users never log into Spotify.
- **Apple's iTunes Search API** for 30-second previews. It needs no key.
- **sharp** (the image library Next.js uses) to read an album cover's main colour on the server, for the Feed's tints.
- **Web Push** (the `web-push` library) for notifications.
- **Vercel** (free Hobby plan) for hosting, connected to the GitHub repo, which is public (Vercel's free plan only allows collaborators on public repositories). Merging into `main` deploys the live site; every other branch gets a preview that uses the test project.
- **Secrets.**
  - The Spotify client secret and the Supabase keys go in `.env.local` and `.env.development.local`. These must never be committed, and `.gitignore` covers them.
  - The notification keys live only in each Supabase project's Vault.

### Spotify notes (2026 rules)

- The app owner needs Spotify Premium. The app is in Development Mode.
- Search results are capped at 10 per request.
- Some endpoints and fields have been removed, so check the current docs rather than relying on memory.
- Client Credentials search works for this app (confirmed on 26 November 2026).
- There are two Spotify apps:
  - the live one, whose keys are only in Vercel's Production settings;
  - "Radia Test" (30 November 2026), for local work and previews, whose keys are in `.env.development.local` and Vercel's Preview settings.
- Spotify no longer provides 30-second previews. Radia finds them on iTunes instead:
  - by title, artist and length;
  - in the Australian store first, then the US one;
  - iTunes allows about 20 calls a minute.
- Each post has an "Open in Spotify" button that links to the track's Spotify URL.

## How the week works

- Reveal time is **Sunday 13:00, Australia/Brisbane** (UTC+10, no daylight saving). It's one setting, `REVEAL_SCHEDULE` in `src/config.ts`, so it's easy to change.
- A "week" is identified by its reveal timestamp.
- Between reveals, each user can pick a song for the upcoming reveal. They can change it or add a caption as often as they like until the reveal.
- At the reveal, the picks lock and become visible to each picker's friends and group-mates (see "Friends and groups"). They stay visible on the Feed until the next reveal replaces them.
- Users who didn't pick simply don't appear that week.
- **Streaks.** A streak is the number of revealed weeks in a row someone has picked a song, counting back from the latest reveal.
  - It only changes at a reveal: up by 1 if they had a pick for it, back to 0 if they didn't. Picking mid-week changes nothing until the reveal, so a streak never gives away whether someone has picked for the upcoming week.
  - It shows as a small pink flame with the number inside (`src/components/streak-flame.tsx`), next to the person's name on their Feed posts and their profile, from 2 weeks upwards.
  - The database works it out (`pick_streaks`, through `src/lib/streaks.ts`) from the picks you're allowed to see, so only you and the people you're connected to have one, and a pick for a reveal still to come never counts, even if asked about early.
- **Hiding picks must be enforced in the database**, using Supabase row-level security. Hiding them only in the page code isn't enough. Nobody may read another user's pick before its reveal time, and nobody may ever read the pick of someone they aren't connected to.

## Friends and groups

You only see the songs, profiles and past picks of people you're connected to: your friends, and the members of the groups you're in. The one exception is search: anyone on Radia can find anyone else by name, but that shows only their name and profile photo.

- **Visibility rule.** You can see someone's songs, profile and past picks only if you're friends with them or you share at least one group with them.
  - This is enforced in the database security rules (row-level security), not just in the pages.
  - Test it with accounts that are strangers, friends and members of the same group (`npm run test:db` does).
  - Strangers can see only your name and current profile photo, through search and friend requests.
  - Comments follow the same rule: you only see comments from people you're connected to.
  - So do likes, except that a post's owner sees every like on it.
  - So do streaks: a stranger's streak is never shown or sent.
- **Friends.**
  - Every user has a personal code and a personal QR code.
  - A code is 8 capital letters and digits, without the easily confused 0, O, 1, I and L. It's shown in two halves, like K7MP-3QXR.
  - Entering someone's code or scanning their QR code makes you mutual friends straight away, with no request.
  - Anyone can replace their own code.
  - Users can unfriend someone ("Remove friend" on their profile).
- **Finding friends by name.**
  - On the People page, anyone can search everyone on Radia by name, after typing at least 2 letters. It shows at most 10 results, with only names and profile photos.
  - Each result has an "Add friend" button, which sends a friend request. The profiles of people you share a group with have the same button.
  - The other person accepts or declines the request on their People page. Accepting makes you mutual friends.
  - Declining just removes the request, and the sender isn't told.
  - If two people ask each other, they become friends straight away.
  - A dot on the planet icon shows when a request is waiting.
  - Everyone can be found. There's no setting to hide from search (Lewis decided on 27 November 2026).
- **Groups.**
  - Anyone can create a group or join one, and a person can be in several groups.
  - Each group has its own invite code and QR code.
  - The group's creator can replace the code if it leaks, and can remove members.
  - Users can leave a group.
    - If the creator leaves, the longest-standing member takes over.
    - When the last member leaves, the group is deleted.
  - Each group gets its own colour, assigned automatically.
  - Groups have no chat or messaging.
- **QR codes and links.**
  - Both kinds of QR code open a link: `/add/CODE` for a person and `/join/CODE` for a group.
  - A logged-in person gets one confirming tap ("Add friend" or "Join group").
  - A logged-out person goes to sign-up, which says who invited them. The friendship or group membership is created once they've signed up.
- **The owner account.** Lewis's account is the app owner.
  - When friends and groups went live (27 November 2026), everyone who had already signed up became Lewis's friend only. They didn't become each other's friends, and they weren't put in a shared group.
  - Everyone who signs up since becomes Lewis's friend automatically, whether or not they came through someone's link. They don't become friends with anyone else unless they add each other or share a group.
  - The owner account and the on/off switch for this automatic friending live in one place: the one-row `app_settings` table, edited in Supabase's Table Editor. Lewis can turn the switch off without code changes. `npm run owner` sets the owner.

## Sign-up and privacy

- Sign up with display name, email and password. No code is needed, so anyone can sign up (Lewis decided on 27 November 2026).
- There's one account per email address. Supabase refuses a second one, whatever the capitals.
- Names can be up to 30 characters, and passwords need at least 8.
- **Accounts are created only by the app's server.**
  - Supabase's own public sign-up stays switched off, so nobody can skip the server's checks.
  - Email confirmation is off too, and no emails are sent. Supabase's free sender only manages 2 an hour.
  - Email addresses aren't verified.
- The password fields on the login and sign-up screens have an eye icon that shows or hides the password.
- Users must be logged in to see any page except login and sign-up.
- The `/add/CODE` and `/join/CODE` links send logged-out visitors to sign-up, and they're connected once they've signed up. If a link's code has been replaced, sign-up says so, and they can still sign up.

## Notifications

Push notifications on phones and computers, from Lewis's request on 27 November 2026.

- Each person turns notifications on for each device, in the first-run setup or in Settings. Each kind has its own on/off switch, and all are on by default.
- The four kinds:
  1. **Sunday reminder**, 3 hours before the reveal (10am Brisbane time), only to people who haven't picked a song yet: "Don’t forget to submit your song of the week before 1pm today :)"
  2. **The reveal**, to everyone, at the reveal time: "They’re out! Come and see what songs your friends have been loving this week"
  3. **Friend request**: "Sam sent you a friend request"
  4. **Request accepted**: "Sam accepted your friend request"
- Tapping a notification opens the right page: the song picker, the Feed's reveal, People, or the friend's profile.
- On iPhone, notifications only work after Radia has been added to the Home Screen and opened from there (iOS 16.4 or later). Settings explains this.
- **Timing.** The weekly notifications are timed from the reveal setting in `src/config.ts`, so they move with it. The reminder's 3 hours is `REMINDER_HOURS_BEFORE_REVEAL`.
  - A timer in the database (Supabase Cron) asks the app every 15 minutes whether anything is due.
  - Each weekly notification is recorded when sent, so it goes out only once.
  - Vercel's free timers can run up to an hour late, so they aren't used.
- **Keys.** No new accounts or services are needed. A script generates the notification keys and keeps them in each Supabase project's Vault, never in the code.
  - `npm run notifications:setup` sets up the test project. Its timer runs but calls nothing, because the test project has no site address.
  - `npm run notifications:setup -- --live --site https://radia-omega.vercel.app` set up live and turned on its timer. Running it again changes nothing, and it never replaces the keys, which would stop every device's notifications.

## Pages (phone-first)

Design for a phone screen about 390px wide first. It should still look fine on desktop.

1. **Login / Sign up.**
   - The password fields have a show/hide eye icon.
   - Sign-up asks only for a name, email and password.
   - Someone who arrives through a QR code or link sees who invited them, and is connected once they've signed up.
   - In an app's built-in browser (Instagram, Messenger, WhatsApp, TikTok, Snapchat…), these pages and the `/add/` and `/join/` pages say to open Radia in Safari (or Chrome on Android), with a "Copy link" button.
   - In the Home Screen app, log-in says "Welcome to the Radia app! Log in once more to finish setting up."
2. **Home, the stereo countdown.** This is the landing page after login.
   - **The stereo.** A retro portable stereo/radio illustration in SVG, based on Lewis's sketch:
     - a carry handle;
     - two dials and buttons on top;
     - a big oval speaker window in the centre, with "COUNT" above and "DOWN" below the time;
     - "Radia" written in script on the front.
     - No real brand name.
   - **The countdown** runs live in large red digits inside the oval (days, hours, minutes, seconds) to the next Sunday 1pm reveal.
   - **The animations:**
     - the tuning needle moves across the week;
     - the dial pointers tick;
     - an "on air" light shows once you've picked;
     - the stereo shakes in the last 10 seconds, then celebrates at zero ("THE PICKS ARE IN!").
   - Tapping the centre oval opens the song picker.
   - Under the stereo: "What’s your song of the week?" and, smaller and in italics, "pick a songgg, any songgg".
   - The user's current pick for the upcoming week, if they have one, with its preview and an option to change it.
   - After a reveal, a banner links to the Feed's reveal until this device has seen it.
   - The first-run setup appears here when this device needs it (item 10).
   - "Add your first friends" appears under the stereo for someone new (item 11).
3. **Song picker.**
   - A search bar that searches Spotify as you type (at least 2 letters), with a short delay.
   - Results show album cover, song and artist.
   - Tapping a result shows a confirm screen with an optional caption (up to 150 characters).
   - Saving creates or updates the user's pick for the upcoming week. It also looks up the song's preview.
4. **Feed.**
   - The most recent revealed week from everyone you're friends with or share a group with, as one combined, Instagram-style vertical scroll of posts. Each person appears only once.
   - Each post is compact, so the next one peeks in on a phone. It has:
     - the person's name and avatar at the top, with their streak's flame (from 2 weeks up) and small coloured tags for the groups you share;
     - the album cover, about two-thirds of the width, with its colours glowing softly behind it and a button to play the 30-second preview;
     - like Spotify, a subtle tint behind the whole post: a dark, gentle version of the cover's main colour, blended with Radia's plum, fading into the normal background lower down (`src/lib/album-colour.ts`).
       - The colour is worked out once, when the pick is saved (`src/lib/album-art.ts`), and stored with it (`album_colour`).
       - Grey covers, picks without a colour, and any tint the text (white, mist or lilac) wouldn't be easy to read on get the normal background instead. `npm run test:colours` tries every colour.
       - A post's own page has the same tint.
     - the song title and artist;
     - an action row: a heart (like), comments, and a small "Open in Spotify" pill with Spotify's logo;
     - "Liked by Sam and 3 others", with up to three small faces (see "Likes" below);
     - the caption, after the person's name in bold (no quotation marks), in white and a little larger than the comments, so it reads as the post's own words;
     - the latest two comments, smaller and muted, with names in lilac (each cut off after two lines), then "View all N comments", or a quiet "Add a comment…" when there are none.
   - **Likes.**
     - Double-tap the cover (a heart bursts out) or tap the heart. Tap the heart again to unlike. Double-tapping never unlikes.
     - The heart fills in straight away and saves in the background. If saving fails, it goes back and a short note says so.
     - You can't like your own post, and there's one like per person per post.
     - "Liked by Sam" for one like, "Liked by Sam and 3 others" for more, and nothing when there are none. It names someone else if anyone else liked it, otherwise "you".
     - Tapping it opens a sheet that slides up from the bottom, listing everyone who liked it, newest first. Tapping a name opens their profile.
     - You only see likes from people you're connected to (and your own). The post's owner sees everyone who liked it.
   - **Comments** open in the same slide-up sheet, over the Feed (never a new page): from the comment button, "View all N comments", the inline comments, or "Add a comment…".
     - The comment button and "Add a comment…" open it with the box focused, so the keyboard comes straight up.
     - It lists every comment, oldest first, starting at the newest, with the box pinned at the bottom. With the iPhone keyboard up, it fits the space above the keyboard.
     - Posting keeps you in the sheet: the comment appears straight away, the box clears, and the post's inline comments update behind it. If it can't be saved, it disappears and your words go back in the box with a note.
     - Deleting (your own comments, and any on your own post) asks first and works the same way.
     - The Feed loads each post's comments with it (only a week's worth), so the sheet opens instantly.
   - **The slide-up sheet** (`src/components/bottom-sheet.tsx`) closes when you swipe it down, tap the dimmed page behind it, tap ✕, or press Esc / use the back gesture, and leaves the Feed exactly where it was.
   - **The reveal.** The first visit after a reveal plays it: each post unveils in turn as you scroll, with a burst at the end. "Replay the reveal" plays it again.
   - Before the very first reveal, the Feed shows a friendly empty state.
   - "Add your first friends" appears at the top for someone new (item 11).
5. **Post.** One pick on its own page, for links from elsewhere (such as a profile's grid), with its likes and its comments (up to 500 characters each) listed under it, and the box below them.
   - "← Back" returns to where you came from. If it was opened from a link, it says "← Feed" and goes there.
6. **People** (the planet icon).
   - Friend requests waiting for you, at the top, with Accept and Decline.
   - A search box to find people by name and send them a friend request.
   - "Your code": a compact row with your personal code. Tapping it opens the QR code, "Share link" and "New code" in the slide-up sheet.
   - Your friends and your groups.
   - Buttons to create a group, join a group with a code, and add a friend with a code.
   - Tapping a person opens their profile, and tapping a group opens its page.
7. **Group page.**
   - Its members.
   - "Invite people": a compact row with its invite code. Tapping it opens the QR code and "Share link" in the slide-up sheet.
   - For the creator: "New code" and "Remove" next to each member.
   - "Leave group".
8. **Profile** (yours, or that of someone you're connected to).
   - "← Back" (or "← People" when opened from a link), the avatar (their photo, or a letter initial if they haven't added one), the display name with their streak's flame (from 2 weeks up), and a grid of past revealed picks, newest first.
   - Your own profile has Settings and Log out.
   - A friend's profile has a "✓ Friends" button (like Instagram's "Following"). Tapping it offers "Remove friend".
   - A group-mate's profile has "Add friend", which sends a friend request.
9. **Settings.** "← Back" at the top, then your photo, your name, notifications and log out. The notifications section has:
   - a button to turn them on (or off) for this device;
   - a switch for each kind;
   - a test button;
   - the iPhone Home Screen hint.
   - A "Set up this device" card has "Show the setup again", which opens Home with the first-run setup (`/?setup=1`), even on a device that has finished it.
10. **First-run setup** (Stage 8). A full-screen window on Home, one screen per step, that gets each device to (1) add Radia to its Home Screen and (2) turn on notifications. There's no tour of the rest of the app.
    - **Who sees it:** a device only ever needs one step at a time.
      - Step 1 shows in a phone's browser. It appears straight after sign-up, and each time Radia is opened there, until it's done.
      - Step 2 shows inside the Home Screen app, or on a computer, while this device has no notifications.
    - **Never in the way.**
      - Every screen has a small "Not now", and Esc or the back gesture does the same. "Not now" lasts until Radia is next opened (at most 12 hours).
      - If anything goes wrong, the setup quietly stays away.
      - It respects "reduce motion".
    - **Step 1, iPhone:** "Radia works best from your Home Screen: it opens like an app and can tell you when the songs drop."
      - First, a note that they'll log in once more inside the app, because it doesn't share Safari's login.
      - Then illustrated steps: ⋯ → Share → Add to Home Screen → keep "Open as Web App" on → Add → open Radia from the Home Screen and log in.
      - "I’ve added it" marks it done in that browser, because Safari can't tell.
    - **Step 1, Android:** Chrome's install offer (caught early by a script in the root layout) becomes an "Install Radia" button. Written steps are the fallback.
    - **Step 1, in an app's browser:** "Open Radia in Safari" (or Chrome), with "Copy link".
    - **Step 2:**
      - It explains what they'll get: the Sunday 10am reminder, the 1pm reveal and friend requests. On iPhone it adds that the phone only asks once.
      - "Turn on notifications" runs the same code as Settings (`src/lib/push-device.ts`), then sends the usual test notification.
      - If notifications are refused or blocked, it shows how to allow them (iPhone: Settings → Notifications → Radia), with "Done, check again".
      - Then "You’re all set" → Home.
    - **Progress** is kept on each device (see "Data"), never per account.
11. **"Add your first friends"** (`src/components/first-friends.tsx`). A friendly card at the top of the Feed and under the stereo on Home, for someone with no connections apart from the owner account: no other friends and no groups.
    - It has:
      - their personal QR code, their code and "Share link";
      - the name search, with "Add friend";
      - "Join a group with a code".
    - It goes away by itself once they have another friend (not just a request) or a group, and comes back if they're on their own again.
    - Its ✕ hides it on that device, on the Feed and Home alike (a cookie; see "Data").
    - The server reads who the owner is from `app_settings`. If anything goes wrong working it out, the card quietly stays away.

### Bottom navigation bar

Keep the three-icon bar from Lewis's old designs:
- music note → Feed
- house → Home (countdown)
- planet → People, with a dot when a friend request is waiting

Put the user's avatar in the top-right corner. It opens their profile. Tapping the icon of the page you're already on scrolls it back to the top, as in Instagram.

### On a phone

From the Feed redesign (29 November 2026), so Radia feels like an app:

- **Picking up where you left off** (the Home Screen app only; a browser tab keeps its own place).
  - iOS can close or reset Radia in the background (while you're in Spotify, say), and then opens it again on Home.
  - So Radia notes where you are: the page in a cookie that lasts 30 minutes from when you leave, and the post at the top of the screen in localStorage (`src/lib/resume.ts`, `src/components/resume-tracker.tsx`).
  - If the app opens on Home while the cookie is there, the server sends it straight back to that page (`src/lib/supabase/proxy.ts`), and the page scrolls back to the same post.
    - It waits until the post is really on the page: while a page streams in, React briefly holds new content in a hidden holder, where the post's position reads as 0 (since 2 December 2026; before, the page could jump to the top instead).
  - Moving to Home within Radia clears the note. The note is only the page, so the reveal never replays.
- **The keyboard doesn't hide things** (`src/lib/keyboard.ts`; nothing changes on computers):
  - the slide-up sheet sits just above it;
  - a form's button (such as "Save pick" under the caption) stays in view while you type, without pushing the box off the top;
  - search boxes (Find friends, the song picker) move to the top while you type, so the results have room.
- A double tap doesn't zoom the page (pinching still does).
- **Pull to refresh** on the Feed, People and profiles (`src/components/pull-to-refresh.tsx`).
  - Pulling down from the very top fetches the page's data again (new posts, likes, comments, friend requests) without reloading the app, so nothing you've typed or opened is lost.
  - A small stereo dial drops in from the top, turns as you pull, and spins while it refreshes.
  - It only starts when the page is already at the top as your finger goes down, never partway through scrolling, and never while a slide-up sheet or the first-run setup is open.
  - It works in the Home Screen app, which has no refresh button. It replaces the page's own bounce there, and the browser's reload in a phone's browser.
- **"Are you sure?"** is always Radia's own slide-up sheet (`src/components/confirm-sheet.tsx`), never the browser's pop-up. It's used for Remove friend, Leave group, Remove member, New code, cancelling a friend request and Delete comment. It shows the question, what it means, a button to go ahead and one to back out.

### Visual style

- A purple palette: deep violet backgrounds, lighter lilac accents, white text.
- Red countdown digits.
- Rounded cards.
- Playful, but clean and uncluttered.
- Animations respect the phone's "reduce motion" setting.
- Lewis has older designs for reference. Ask him for images if you need them.

## Data

The database's structure is in `supabase/migrations/`. `src/lib/database.types.ts` is generated from it.

- `profiles`: `id` (the auth user), `display_name`, `avatar_url`, `created_at`.
- `picks`: `id`, `user_id`, `reveal_at` (timestamptz), `spotify_track_id`, `track_name`, `artist_name`, `album_name`, `album_art_url`, `album_colour`, `spotify_url`, `preview_url`, `caption`, `created_at`, `updated_at`.
  - There's only one pick per user per `reveal_at`.
  - `preview_url` is an iTunes preview address, or empty.
  - `album_colour` is the cover's main colour as `#rrggbb` (small letters), or empty. The database refuses anything else.
- `comments`: `id`, `pick_id`, `user_id`, `body`, `created_at`.
- `likes`: `pick_id`, `user_id`, `created_at`.
  - One like per person per pick, and never on your own pick.
  - You see likes from people you're connected to on picks you can see, and every like on your own picks.
  - If someone who liked your pick later unfriends you, their like stays, but you can't see their profile any more, so it shows as "Someone".
- `personal_codes`: `user_id`, `code`, `created_at`. Each is readable only by its owner.
- `friendships`: `user_id`, `friend_id`, `created_at`. Friendships are always mutual, stored once each way.
- `groups`: `id`, `name`, `colour`, `invite_code`, `created_by`, `created_at`.
- `group_members`: `group_id`, `user_id`, `joined_at`.
- `app_settings`: one row, with the owner account (`owner_id`) and the auto-friend switch (`auto_friend_owner`).
- `pick_streaks(people, latest, step)`: a database function (not a table) that counts each person's streak from the picks the caller can see, ignoring any pick for a reveal still to come.
- `friend_requests`: `from_id`, `to_id`, `created_at`.
  - There's at most one per pair.
  - A request is removed once it's accepted, declined or cancelled, or once the two people become friends some other way.
- `push_subscriptions`: one row per device that has notifications turned on (`endpoint`, `user_id`, `p256dh`, `auth`). Only the real notification services (Apple's, Google's, Mozilla's, Microsoft's) are accepted.
- `notification_settings`: one row per user, with a switch for each kind. No row means everything is on.
- `sent_notifications`: the weekly notifications already sent (`kind`, `reveal_at`).
- **Profile photos** are in a private storage bucket, `avatars`. The app shows them through `/api/avatars/…`, so the storage rules apply.
- **On each device, not in the database:**
  - the first-run setup's `radia:setup:home-screen` ("added") in localStorage, and `radia:setup:snoozed` ("Not now") in sessionStorage (`src/lib/first-run.ts`);
  - whether "Add your first friends" has been hidden, in the `radia-first-friends-hidden` cookie (a year);
  - in the Home Screen app, where you were (`src/lib/resume.ts`): the page in the `radia-resume` cookie (30 minutes), and the post in view in localStorage (`radia:resume`).
  - Whether notifications are on is read from the device's push subscription.
- Changes to data go through database functions where the rules need it, for example sign-up connections, friend requests and groups.

## Development and testing

- `npm run dev` runs the app at http://localhost:3000 against the test project.
- **Test mode.**
  - `DEV_REVEAL_EVERY_MINUTES=1 npm run dev` (in Git Bash) makes a reveal come round every minute, to try the reveal without waiting a week.
  - It's ignored in production and must never be enabled there.
- **Checks.**
  - **Test settings only.** Without `-- --live`, the test scripts, the other scripts below and `npm run dev` use only `.env.development.local`. If it's missing, incomplete or points at the live project, they stop (`scripts/env-files.mjs`).
  - `npm run test:db`: the database rules, with temporary accounts. It runs on the test project; add `-- --live` for the live one (co-owners only).
  - `npm run test:browser`: walk-throughs in headless Microsoft Edge, with temporary accounts.
    - It runs against the local app and the test project. It needs `npm run dev` running.
    - `-- --live` runs the ones that are safe on the live site.
    - Screenshots go to `.browser-shots/`.
    - The kit presses the first-run setup's "Not now" for every walk-through except the setup's own (`firstRun: true`).
    - `setup-flow` pretends to be iPhones, Android phones and in-app browsers. On the live site, `setup-check` only looks and closes.
    - `likes-flow` covers likes and the slide-up sheet, including a like that fails to save.
    - `first-friends-flow` checks "Add your first friends": who sees it (the owner doesn't count as a friend; it borrows the test project's owner setting and puts it back), what's in it, searching and joining a group from it, going away and coming back, and hiding it.
    - `streaks-flow` checks the flames on the Feed and profiles: 2 and up only, picks for the next reveal not counted, nothing for strangers.
    - `tints-flow` checks the album-colour tints on the Feed and a post's page, including grey covers and picks without a colour.
    - `pull-refresh-flow` pulls down on a pretend touch screen: new comments, likes, friend requests and names arrive without a reload, and short pulls, pulls from further down and pulls with a sheet open do nothing.
    - `comments-flow` covers comments in the sheet (and on a post's own page), including a comment that fails to save and a shorter screen, as with a keyboard.
    - `resume-flow` pretends to be the Home Screen app to check picking up where you left off.
    - Keyboard behaviour is checked by shrinking the screen on a pretend touch screen (`pick-flow`, `friend-requests-flow`).
  - `npm run test:device`: telling devices and browsers apart (`src/lib/device.ts`).
  - `npm run test:notifications`, `npm run test:time`, `npm run test:previews` and `npm run test:colours` (album colours and tints, with no internet).
  - `npm run lint` and `npx next build`.
- **If a change doesn't show up** in `npm run dev` (this has happened with `src/app/globals.css`), stop the server, delete `.next/dev` and start it again.
- **Other scripts:**
  - `npm run owner` sets the owner account;
  - `npm run icons` makes the app icons;
  - `npm run previews:backfill` finds previews for picks without one;
  - `npm run colours:backfill` works out album colours for picks without one (counts only, never songs);
  - `npm run notifications:setup` sets up notifications.
- **Database changes.**
  1. Write a migration in `supabase/migrations/`.
  2. Apply it to the test project with the Supabase CLI (`supabase db push`).
  3. Run the checks, and only then apply it to live (co-owners only).
  4. Regenerate `src/lib/database.types.ts`.
- **Rolling out.** Nobody pushes to `main` directly. GitHub's "Protect main" ruleset requires a pull request and blocks force pushes and deleting `main`. No approvals are needed (see "Working together").
  1. Work on a branch named `<name>/<task>` and push it. Its Vercel preview uses the test project.
  2. Open a pull request, try the change on its preview, and run the checks.
  3. Without a database change, the author merges it (telling the group chat first if it's big).
  4. With a migration, a co-owner (Lewis, Ben or Sidd) merges it. Their Claude Code checks it has been applied to the test project and the checks pass there, and only then applies it to the live database and merges. If the code on `main` would break with the new database, release in steps, as with likes:
     - first a change that works with both the old and new database;
     - then the migration;
     - then the rest.
  5. Merging deploys the live site. Afterwards, check the live site works and post a one-line summary in the group chat. When a co-owner merges, their Claude Code also runs `npm run test:browser -- --live`, confirms the live data is unchanged, and updates "Current status".
- **Privacy when checking the live database.** Print counts only. Never print anyone's email, or the songs picked for a reveal that hasn't happened yet.

## Out of scope for now

Following, group chat or messaging, native iOS/Android apps, the BeReal "post to see" rule, Spotify user login, and a setting to hide from search.

## Next.js notes for Claude

@AGENTS.md
