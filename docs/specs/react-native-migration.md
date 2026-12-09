# Radia on the App Store: moving to React Native

A plan, December 2026. **Status: draft for the co-owners (Lewis, Ben, Sidd) to agree.**

## In short

- We build a native iPhone app with React Native (using Expo) **alongside** the web app, which keeps running.
- The Next.js server on Vercel stays as the backend for both. The database, its row-level security and `npm run test:db` stay exactly as they are.
- **The priority this round is that every privacy rule stays enforced and tested, not that the screens look identical.** The app gets every feature the web app has, on plainer screens. The full stereo drawing and the polished animations wait for round two.
- It runs in stages, with **tests written before the code they check**: first the security and test baseline, then the shared logic, then the server's API for the app, then what the App Store requires, and only then the app's screens.
- iPhone only for now. A co-owner's Mac does the few steps that need macOS, and everything else works from Windows.

## Decided (9 December 2026)

| Question | Decision |
|---|---|
| The web app | Keeps running for everyone (Android, desktop, the admin centre) and shares its logic with the iPhone app. |
| Platforms | iPhone only in this round. Android can follow later from the same code. |
| macOS | A co-owner's Mac, for local iPhone builds and simulator runs. Expo's cloud services are the backup. |

The tools below are recommendations. Change them at Stage 0 if you'd rather.

## Words used here

- **Expo:** a toolkit on top of React Native that handles most of the iPhone-specific setup.
- **EAS** (Expo Application Services): Expo's cloud service that builds the iPhone app (EAS Build) and uploads it to Apple (EAS Submit), with no Mac needed. The free plan limits builds each month.
- **Expo Router:** routing based on files and folders for the app, much like Next.js's App Router.
- **App Store Connect:** Apple's website for the app's listing, testers and submissions.
- **TestFlight:** Apple's app for installing beta builds before they're on the App Store.
- **APNs** (Apple Push Notification service): how notifications reach an iPhone app. It replaces Web Push in the app.
- **Universal links:** ordinary `https://` links (such as `/add/CODE`) that open the app if it's installed, and the website if not.
- **Keychain:** the iPhone's encrypted store for secrets such as a login.
- **Jest and React Native Testing Library (RNTL):** unit and component tests for the app (Vitest doesn't run React Native well).
- **Maestro:** end-to-end tests that tap through the real app in Apple's simulator, written as short YAML files.

## How it fits together

```
 iPhone app (Expo)                          Web app (Next.js pages)
   │                                            │
   │ reads (user's own login) ──────┐           │ server components and actions
   │                                ▼           ▼
   │                        Supabase: Postgres + row-level security
   │                                ▲
   │ writes, search, sign-up        │ (user's login; secret key only where needed)
   └──────────► Next.js server on Vercel: /api/app/v1/*
                (Spotify, sign-up, Google/Apple linking, APNs)
```

**The rules for the app:**

1. **Privacy stays in the database.** The app uses the same publishable key and the person's own login as the web app, so row-level security decides what it can see, and `test:db` proves those rules whichever app is asking.
2. **Reads go straight to Supabase** through the shared data layer (today's `src/lib/db`), so they're under row-level security by construction.
3. **Every write goes through the server** (`/api/app/v1/*`), which calls the same functions as the web app's server actions. That keeps the checks that only live on the server today (song details from Spotify, caption cleaning, comment notifications), and gives both apps one tested code path.
4. **Anything that needs a secret key stays on the server:** Spotify, sign-up, Google and Apple linking, invite look-ups for logged-out visitors, and sending notifications.
5. **The app holds no secrets.** Anything in an app's bundle is public, so it contains only the Supabase address, the publishable key and the API's address.
6. **The app's API accepts only a bearer token** (`Authorization: Bearer …`), never the login cookie, so other websites can't call it on someone's behalf. It checks the token's signature and expiry on every request.

**Staying web-only:** the admin centre, link-preview cards and the invite pages for people without the app, the Home Screen setup step, the in-app browser notice, the service worker and the web manifest.

**Where the code goes:**

- The web app stays at the root, so Vercel and everyone's setup are unchanged.
- **`packages/core/`** holds the shared logic: plain TypeScript with no React, Next.js or Node built-ins. Its only dependencies are `zod` and the supabase-js types.
- **`mobile/`** holds the Expo app, with its own `package.json` and lockfile, so React Native's React version never clashes with Next.js's. It reads `packages/core` through Metro's `watchFolders` (Metro is React Native's bundler) and a TypeScript path.
- **`mobile/AGENTS.md`** says, like the Next.js note, that Expo and React Native change quickly and Claude's training data lags: read the docs for the pinned SDK before writing code.
- CLAUDE.md gets a short iPhone app section, and `.claude/rules/mobile.md` gets the details.

## The stages

Every stage ends the usual way: `npm run gate` green, the `code-reviewer`, then a pull request. Stages 2, 3, 4 and 6 run through `/refactor` or `/feature`, so their tests are written, reviewed and **locked before any code**. Each stage is several small pull requests, not one big one.

### Stage 0: Decide and set up (no code)

**Accounts** (a co-owner, as they cost money or need the Mac):

- **The Apple Developer Program** (US$99 a year).
  - As an *individual*, the App Store shows that person's legal name as the seller.
  - As an *organisation*, it shows a company name, but needs a registered business and a D-U-N-S number.
  - Other people are added in App Store Connect with their own roles.
- **A bundle identifier** (such as `com.<name>.radia`). It can never change once the app is published.
- **An Expo account** (free) for EAS.
- **In Apple's developer site:** an APNs key, and Sign in with Apple turned on. **In Google Cloud:** an iOS sign-in client for "Continue with Google".

**To agree in the group chat:**

- **Blocking and reporting** (Stage 4a), including whether admins may see the text of a reported comment or caption. The admin centre doesn't allow that today.
- **Deleting your account** (Stage 4b): what goes, and a change to the "Never delete real data" rule so that a person deleting their own account is allowed.
- **The domain.** Universal links are tied to the domain built into each app version. If Radia is getting its own domain, move to it before the first App Store build, as changing it later breaks links in older installs.
- **Music terms.** Check Spotify's developer terms and branding rules, Apple's iTunes Search API terms and Deezer's terms for an App Store app (attribution, logos, previews). App Review may ask.
- **A privacy policy and terms of use.** The App Store needs both, and the reporting rules depend on the terms.
- **App Review Guidelines.** Re-read them now. This plan follows them as they stood in mid-2026.

### Stage 1: Security and test baseline (tests only, web unchanged)

**Goal:** know exactly what's protected and tested today, so every later stage can show nothing was lost.

1. **A parity checklist** (`docs/specs/react-native-parity.md`).
   - Every rule in CLAUDE.md and `.claude/rules/` is listed, with the tests that prove it on the web today.
   - Later stages add the tests that prove it in the app.
   - A rule with no test gets one now.
2. **A coverage floor.**
   - Turn on Vitest's coverage report for `src/` and record the baseline.
   - The gate fails if coverage drops below it. The floor later covers `packages/core` and the app's API too.
3. **A trust audit:** everything the server checks that the database doesn't, and where it goes in the app.

   | Today, on the server | Why it matters for the app | Plan |
   |---|---|---|
   | `savePick` takes the song's details from Spotify, not from the browser | The app mustn't be trusted with song details | Stays on the server: the app sends only a track ID and caption |
   | Captions are cleaned and length-checked | The database checks length, not cleaning | A shared core function, used by both apps |
   | `postComment` sends the comment notification | A comment saved straight to Supabase would skip it | Comments go through the server |
   | Sign-up uses the secret key, and the auth hook refuses public sign-ups | The app can't sign up with the publishable key | A sign-up endpoint on the server |
   | Google linking happens in `/auth/callback` (old password replaced, other logins ended) | A native Google login never visits that route | Enforced by the server on every app request (Stage 3) |
   | Invite look-ups (`check_code`) and the owner's card use the secret key | Logged-out screens need them | Read-only endpoints that return only names |
   | Profile photos are served through `/api/avatars` | The app has no login cookie | The same storage rules, with a bearer token |
   | No limits on sign-ups, friend requests or comments (only on timings) | A JSON API makes scripted abuse a little easier | Add per-account limits (per-address for sign-up) in Stage 3, for both apps |

   **A known gap that isn't new:** anyone logged in can get their own access token and write their pick straight to Supabase. The database still enforces the reveal timing and limits artwork and preview addresses to Spotify's and Apple's, but not the song's title. The app doesn't make this worse. One option for later is to let only the server write picks.
4. **Fill the gaps** found above, in `test:db` and the unit tests.

**Done when:** the checklist is complete, the coverage floor is in the gate and CI, and nothing behaves differently.

### Stage 2: Shared core (`/refactor`, web unchanged)

**Goal:** one copy of the logic for both apps, with behaviour unchanged.

1. **A short trial first.** A throwaway Expo project imports a file from `packages/core` and runs it in the simulator and in Jest. If Metro won't cooperate, switch to npm workspaces. Decide here, before moving any code.
2. **Move into `packages/core`,** with tests of current behaviour locked first:
   - the settings (`REVEAL_SCHEDULE`) and the week's timing (`weekly-time`, and the calculations in `reveal/times` and `reveal/clock`);
   - pick and comment rules, text length and codes;
   - the music schema and matching;
   - lock-in status and wording, streaks, notification wording and the explicit "E";
   - the data layer (`src/lib/db`);
   - what each page loads (Feed, post, profile, group, People), written as functions that take the client to use.
3. **Slimmer server actions.** Each one checks the login, calls the core function, then redirects or refreshes. Nothing else.
4. **Script paths.** Update `scripts/` for the files the logic tests load directly in Node.
5. **A lint rule** stops `packages/core` importing React, Next.js or Node built-ins.

**Done when:** the web app behaves identically, every existing test passes unchanged apart from import paths, and the coverage floor holds.

### Stage 3: The app's API (`/feature`, web unchanged)

**Goal:** everything the app needs from the server, secured and tested before the app exists.

**The login check** (one function used by every endpoint):

- It reads only `Authorization: Bearer <access token>`, never cookies or the query string (which ends up in logs).
- It verifies the token's signature and expiry with Supabase. A missing, malformed, forged or expired token, a refresh token, or a deleted account gets a `401` in JSON, never a redirect.
- It makes a Supabase client acting as that person (publishable key and their token), so row-level security applies to everything the endpoint does.
- **It runs the Google and Apple linking protection** whenever it sees an email account newly linked to Google or Apple, so the protection never depends on the app remembering to ask for it.
- `src/proxy.ts` leaves `/api/app/*` alone.

**Endpoints**, all JSON under `/api/app/v1/`. They reuse the logic of today's server actions and API routes:

- sign-up, after login (connecting a new account through its invite), invite look-up;
- song search and previews, saving or removing a pick;
- comments, likes;
- friends (by code, requests, accept, decline, remove), groups (create, join, leave, remove a member, new code), your personal code;
- your name and photo, profile photos;
- notification devices, switches and the test notification;
- the admin centre's events (visits, timings, plays, Spotify opens);
- `status`, which gives the oldest app version still supported.

Stage 4 adds deleting your account, blocking and reporting.

**Keeping old app versions working.** Once a build is on people's phones, it keeps calling the same API for months. `v1` may only grow (new fields, new endpoints) and never break. A breaking change goes into a `v2` while `v1` keeps working, and `status` lets the app ask people with very old builds to update.

**Tests first:**

- **Unit tests** (Vitest, with the fakes). For every endpoint: refused without a token or with a bad one, input checks, the core function called with the person's own client, and errors turned into friendly messages.
- **A new `npm run test:app-api`**, like `test:link-previews`. It runs against `npm run dev` and the test project, with real temporary accounts and real tokens, and checks that:
  - missing, malformed, forged, expired and refresh tokens are refused;
  - a stranger, a friend and a group-mate each get exactly what the database rules allow;
  - a pick is refused once its reveal has passed, and no endpoint returns anyone's upcoming pick;
  - sign-up through the publishable key is still refused;
  - the linking protection runs.

**Done when:** all of this is green and the `code-reviewer` and `/security-review` are clean. Merging deploys it to the live site, but nothing calls it yet.

### Stage 4: What the App Store requires (one `/feature` each)

Each part ships **to the web app first**, so its rules are live and tested before any app uses them. Database changes follow the usual process: agreed in the group chat, one at a time, applied to live by a co-owner.

**4a. Blocking and reporting.** Guideline 1.2 says apps with content from users must let people report content and block abusive users, filter objectionable material, and publish a way to contact the developers.

- **A `blocks` table.**
  - The visibility rule becomes "connected, and neither has blocked the other".
  - The change goes in the shared connection check that the policies and functions use, so it covers posts, comments, likes, profiles, streaks, the lock-in functions, search and friend requests.
  - Blocking ends a friendship and any pending request.
  - The spec decides what shared groups do (for example, both stay in the group but don't see each other's posts, comments or rings).
  - **This is the biggest change to the privacy rules Radia has had,** so it gets the most tests.
- **A `reports` table.** The person reporting can add a report and nothing else. Reports are read only through admin-only functions, and Stage 0 decides whether they include a copy of the reported text.
- **Also needed:**
  - a light filter on names, captions and comments;
  - terms of use, agreed at sign-up, saying abusive content isn't tolerated;
  - a contact address;
  - reports answered within 24 hours, which is what Apple expects.
- **`test:db`:** every visibility rule with a blocked friend, a blocked group-mate and a stranger, blocking in both directions.

**4b. Deleting your account.** Guideline 5.1.1(v) says apps that let people create accounts must also let them delete them inside the app.

- A confirm sheet, then the server deletes the account with the secret key.
- `test:db` already checks what happens when an account goes (its picks, comments, likes, friendships, requests and groups). Add its photo in storage, its notification devices, its admin-centre rows and the handover of groups it created.
- Apple requires that deleting an account which used Sign in with Apple also revokes its Apple login, through Apple's API.
- Update "Never delete real data" in CLAUDE.md.

**4c. Sign in with Apple.** Guideline 4.8 says an app that offers Google login must also offer a login that keeps people's details private. Sign in with Apple is the safe way to meet it.

- The auth hook allows Apple accounts as well as Google ones.
- Apple may hide the person's email behind a relay address, and gives their name only once, at the very first login. The app sends the name to the server then, or Welcome asks for it, as it does for Google.
- An Apple login with the same email as an existing email account gets the same protection as Google: the password is replaced and other logins end.
- The button is optional on the web.

**4d. Notifications through APNs.**

- **Recommended:** the server sends to Apple directly, with an APNs key kept in Vault like the web push keys. Notification text (names, the start of a comment) then goes only from Vercel to Apple.
  - The alternative, Expo's push service, needs less code, but every notification would pass through Expo.
- **Devices:**
  - Each device row records its kind (web or iPhone), its token and its environment. Development builds use Apple's sandbox, while TestFlight and the App Store use production.
  - Only the owner can see or change their own device rows.
  - Tokens Apple says are gone are removed, as web subscriptions are now.
- **Unchanged:** the five kinds, their switches, the once-only rule and the screen each one opens. The screen is carried in the notification as a link.
- **Tests:** `test:notifications` gains APNs checks (sandbox), and `test:db` the device rules.

**4e. Links and pages.**

- **`/.well-known/apple-app-site-association`** for `/add/*` and `/join/*`, served logged out with no redirect. `test:link-previews` checks it.
  - In the app, an invite link still needs the same one confirming tap ("Add friend" or "Join group") as on the web.
- **Privacy policy, terms of use and support pages,** public and in British English.

### Stage 5: The app's skeleton and test kit

**Goal:** an app that does one thing (logging in) from end to end, with every test layer and check working, before any real screens.

- **`mobile/`:** Expo, Expo Router and strict TypeScript, with ESLint, a pinned SDK version and `mobile/AGENTS.md`.
- **The login lives in the Keychain** (`expo-secure-store`, using the encrypted-session pattern from Supabase's Expo guide), never in plain storage. Logging out clears it and ends the session on Supabase too.
- **Settings for each kind of build.**
  - Development and preview builds use the test project and a test API address.
  - Production builds use the live project, and only co-owners make them (with EAS's environment settings), as only co-owners use live keys now.
  - A check fails the build if anything that looks like a secret key is in the bundle.
- **The test layers:**
  - Jest (`jest-expo`) and RNTL for components and logic;
  - Maestro flows in the simulator, against the test project, with temporary accounts (on the co-owner's Mac, or in Expo's cloud).
- **The gate and CI.**
  - `npm run gate` also runs the app's lint, types and Jest tests, and a new CI job does the same.
  - A macOS CI job builds the app for the simulator, so a broken iPhone build shows on the pull request. GitHub's macOS runners are free for public repositories.
  - `lock-check` and `red-check` learn Jest, so `/feature` works for the app.
- **The first working slice:** log in with email, see Home greet you by name (read from Supabase through the database rules), log out. It gets a Maestro flow and `test:app-api` checks.

**Done when:** the slice runs in the simulator and on a real iPhone (EAS can install development builds on registered iPhones), and every check runs in CI.

### Stage 6: The screens (one `/feature` each, tests locked first)

**For each screen group:**

1. The spec names the screen's test IDs.
2. The `test-writer` writes RNTL tests and a Maestro flow from the web app's behaviour and the parity checklist.
3. The tests are reviewed and locked.
4. The screen is built until they pass.

**In order, riskiest first:**

1. **Login:** email sign-up and login, Google, Apple, Welcome, invite links opening the app (with the invite carried through sign-up), log out.
2. **Home and the picker:**
   - Home: the countdown to the reveal, "X of your friends have locked in", your pick.
   - The picker: search, previews, the explicit "E", the caption, and saving, including being refused once the reveal has passed.
3. **The Feed and posts:** the latest reveal, likes, the comments sheet, the post page, coming back to the same post, and reporting and blocking.
4. **People:**
   - requests, search, your code with its QR code and share link, scanning someone's code with the camera;
   - friends and groups with jade rings, creating and joining groups;
   - the group page with the creator's controls;
   - profiles with the friend buttons.
5. **Settings:** photo (choosing and the size limit), name, turning notifications on, the switches and test, blocked people, deleting your account.
6. **Finishing:** notifications opening the right screen, a simple reveal animation, and the countdown in Share Tech Mono. The full stereo drawing is round two.

**The look in this round:**

- **Kept:** the Mauve dusk colours (the tokens copied into the app's theme), Radia's fonts, rounded cards, Radia's own confirm sheet and British English.
- **Accessibility:** touch targets of 44 points, text contrast of 4.5:1 and "reduce motion" respected.
- **Not yet:** exact layouts, the stereo drawing and the polished reveal.

### Stage 7: Hardening

- **Security:**
  - `/security-review` and the `code-reviewer` on the whole app, and `npm audit` for `mobile/`;
  - no tokens in logs or crash reports, and the bundle check passes;
  - deep links do only what the web's invite links do.
- **Privacy:**
  - App Store Connect's App Privacy answers: name, email, photos, posts and comments, user ID, notification tokens, and the admin centre's visits and timings. All of it is linked to the person, and none of it is used for tracking.
  - Apple's privacy manifest.
  - Export compliance (Radia only uses standard HTTPS).
- **Real iPhones:** a few iOS versions and screen sizes, a slow connection, and notifications while the app is closed.
- **The parity checklist:** every rule ticked for the app.

### Stage 8: TestFlight with friends

- A co-owner makes the production build (live project) and uploads it with EAS Submit.
- **Testers:**
  - internal testers first (up to 100 App Store Connect users, no review needed);
  - then friends through an external TestFlight link. Its first build needs Apple's beta review, and each build expires after 90 days.
- **Run through at least two Sunday reveals:** the 10am reminder, the 1pm reveal, comments, requests, invite links, and deleting a throwaway account.

### Stage 9: App Store submission

- **The listing**, in British English: name, subtitle, description, keywords, screenshots at the required iPhone sizes, the support and privacy policy addresses, and the age rating questions (content from users counts).
- **Review notes and a reviewer account** on the live project.
  - It needs content to see, so give it a few demo accounts with picks in a demo group (agreed by the co-owners).
  - Turn the owner auto-friend switch off while making it, so Apple's reviewer isn't shown Lewis's real picks.
  - The notes explain the weekly reveal, as the Feed can look quiet mid-week.
- **Release** manually once it's approved.
- **After launch:** every new feature lands in `packages/core`, the API and both apps. `v1` never breaks, and `status` retires very old builds.

## Tests, today and after

| Today | What it proves | In the migration |
|---|---|---|
| `test:db` (about 540 checks) | The privacy rules, against the test project | **Unchanged, and the backbone.** Extended for blocking, reports, deletion, iPhone devices and Apple accounts |
| Unit tests (about 920, Vitest) | Server actions, API routes, proxy, notifications, stereo | Kept. Logic tests move with the code into `packages/core`, and the app's API gets its own |
| Logic tests (`test:time` and others) | Single files: timing, devices, previews, colours | Move with their files into `packages/core` |
| `test:notifications` | Real Web Push | Kept, plus APNs (sandbox) |
| `test:feed-position` (headless browser) | The Feed remembers your place | Kept for the web. A Maestro flow checks the same in the app |
| `test:link-previews` | Invite preview cards, logged out | Kept, plus the universal-links file |
| **New:** `test:app-api` | The app's API: tokens, the database rules through the API, the linking protection | Stage 3 |
| **New:** Jest and RNTL in `mobile/` | The app's screens and logic | Stage 5 onwards |
| **New:** Maestro flows | The real app in the simulator, end to end | Stage 5 onwards |
| **New:** coverage floor | Coverage never drops | Stage 1 |

As now, the tests that need the test project's secret key (`test:db`, `test:app-api`, Maestro) don't run in CI. Run them before any pull request that touches their area, and run Maestro before every TestFlight build.

## Risks

- **Expo and React Native change quickly,** and Claude's training data lags behind. Pin versions and read the docs for them (`mobile/AGENTS.md`).
- **Two apps to keep in step.** Every new feature costs more from now on.
- **Blocking changes the visibility rule,** the heart of Radia's privacy. It gets the most `test:db` cases and its own pull request.
- **App Review.** The usual reasons for rejection are covered by Stage 4: content from users (1.2), login options (4.8), deleting accounts (5.1.1(v)). The others to watch are a thin app (4.2, not a worry for a real native app) and third-party content (the music terms in Stage 0).
- **EAS's free plan limits builds each month.** The co-owner's Mac can build locally instead.
- **Apple's account holder is a single point of failure.** Add a second admin in App Store Connect.

## Open decisions

| Decision | Recommended | When |
|---|---|---|
| Apple Developer account: individual or organisation, and who holds it | Whoever has the Mac; organisation if you want "Radia" shown as the seller | Stage 0 |
| Own domain before universal links | Decide before the first App Store build | Stage 0 |
| What blocking does in a shared group | Both stay, but neither sees the other's posts, comments or rings | Stage 4a spec |
| May admins see reported text? | Yes, a copy taken when it's reported, admins only | Stage 0 |
| What deleting an account removes | Everything of theirs, with groups handed over as when someone leaves | Stage 4b spec |
| APNs directly, or Expo's push service | APNs directly (notification text stays between Vercel and Apple) | Stage 4d |
| Only the server writes picks | Later, separately: not needed for the app | After launch |
| Maestro in CI (needs the test project's secret key in GitHub) | Not yet: run it on the Mac or in Expo's cloud before builds | Stage 5 |
