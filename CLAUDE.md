# Radia: project brief

Radia is a "song of the week" web app for private groups of friends. Each week, everyone picks one song. All picks are revealed at the same time every Sunday at 1pm Brisbane time, and they stay visible all week so people can talk about them. You only ever see the songs of your friends and the people in your groups. Think BeReal, but for music.

## Who you're working with

- The owner, Lewis, has minimal coding experience. You (Claude Code) are leading the build.
- Explain what you're doing in plain language, briefly. Avoid jargon, or explain it in one line when it's unavoidable.
- Work in small steps. After each step that changes something visible, start the app and tell Lewis exactly what to open and what he should see.
- Ask before installing anything system-wide or creating accounts. When Lewis needs to do something himself (signing up for a service, copying a key), give numbered click-by-click steps.
- Commit to Git after each working step, with a clear message. Push to GitHub at the end of each stage, or when Lewis asks.
- Lewis is on Windows and uses VS Code.
- Use British English in all text the app shows to users.

## Tech stack

- **Next.js** (App Router) with **TypeScript** and **Tailwind CSS**.
- **Supabase** for login (email and password), the database and file storage. Use the free tier.
  - There are two Supabase projects. **Test** is used by `npm run dev` and the test scripts, and its keys are in `.env.development.local`. **Live** runs the real site, and its keys are in `.env.local` and in Vercel.
  - Database changes go to test first. They reach live only after they've passed there.
  - The live database holds real people's accounts and picks. Never delete them when changing the database.
- **Spotify Web API** for song search and album artwork, called only from the server using the Client Credentials flow. Users never log into Spotify.
- **Vercel** for hosting, connected to the GitHub repo. Use the free tier.
- Secrets (Spotify client secret, Supabase keys) go in `.env.local` and `.env.development.local`. They must never be committed. Check `.gitignore` covers this before the first commit.

### Spotify notes (2026 rules)

- The app owner needs Spotify Premium. The app is in Development Mode.
- Search results are capped at 10 per request.
- Some endpoints and fields have been removed, so check the current docs rather than relying on memory.
- **Before building anything else that depends on Spotify, confirm that Client Credentials search works for this app.**
- If it doesn't, stop and tell Lewis. The agreed fallback is Apple's iTunes Search API: free, no key, gives artwork and 30-second previews, limited to about 20 calls per minute.
- Each post has an "Open in Spotify" button that links to the track's Spotify URL.

## How the week works

- Reveal time is **Sunday 13:00, Australia/Brisbane** (UTC+10, no daylight saving). Keep this in one config constant so it's easy to change.
- A "week" is identified by its reveal timestamp.
- Between reveals, each user can pick a song for the upcoming reveal. They can change it or add a caption as often as they like until the reveal.
- At the reveal, the picks lock and become visible to each picker's friends and group-mates (see "Friends and groups"). They stay visible on the Feed until the next reveal replaces them.
- Users who didn't pick simply don't appear that week.
- **Hiding picks must be enforced in the database**, using Supabase row-level security. Hiding them only in the page code isn't enough. Nobody may read another user's pick before its reveal time, and nobody may ever read the pick of someone they aren't connected to.

## Friends and groups

You only see the songs, profiles and past picks of people you're connected to: your friends, and the members of the groups you're in. The one exception is search: anyone on Radia can find anyone else by name, but that shows only their name and profile photo.

- **Visibility rule.** You can see someone's songs, profile and past picks only if you're friends with them or you share at least one group with them.
  - Enforce this in the database security rules (row-level security), not just in the pages.
  - Test it with accounts that are strangers, friends and members of the same group, and show Lewis the results.
  - Strangers can see only your name and current profile photo, through search and friend requests.
- **Friends.**
  - Every user has a personal code and a personal QR code.
  - Entering someone's code or scanning their QR code makes you mutual friends straight away, with no request.
  - Users can unfriend someone.
- **Finding friends by name** (Stage 5).
  - On the People page, anyone can search everyone on Radia by name, after typing at least 2 letters. Results show only names and profile photos.
  - Each result has an "Add friend" button, which sends a friend request. The profiles of people you share a group with have the same button.
  - The other person accepts or declines the request on their People page. Accepting makes you mutual friends. Declining just removes the request, and the sender isn't told. If two people ask each other, they become friends straight away.
  - A dot on the planet icon shows when a request is waiting.
  - Everyone can be found. There's no setting to hide from search (Lewis decided on 27 November 2026).
- **Groups.**
  - Anyone can create a group or join one, and a person can be in several groups.
  - Each group has its own invite code and QR code. The group's creator can replace the code if it leaks.
  - Users can leave a group.
  - Each group gets its own colour, assigned automatically for now.
  - Groups have no chat or messaging.
- **QR codes and links.** Both kinds of QR code open a link: `/add/CODE` for a person and `/join/CODE` for a group. If the person isn't logged in, the link takes them to sign-up, which says who invited them. The friendship or group membership is created once they've signed up.
- **The owner account.** Lewis's account is the app owner.
  - When friends and groups go live, everyone who has already signed up becomes Lewis's friend only. They don't become each other's friends, and they aren't put in a shared group.
  - Everyone who signs up after that automatically becomes Lewis's friend, whether or not they came through someone's link. They don't become friends with anyone else unless they add each other or share a group.
  - The owner account is stored in one config setting, not hard-coded in several places. The setting has an on/off switch for the automatic friending, so Lewis can turn it off later without code changes.

## Sign-up and privacy

- Sign up with email, password and display name. No code is needed, so anyone can sign up (Lewis decided on 27 November 2026; until then sign-up needed a personal or group code).
- There's one account per email address.
- Accounts are created only by the app's server. Supabase's own public sign-up stays switched off, so nobody can skip the server's checks.
- The password fields on the login and sign-up screens have an eye icon that shows or hides the password.
- Users must be logged in to see any page except login and sign-up. The `/add/CODE` and `/join/CODE` links send logged-out visitors to sign-up, and they're connected once they've signed up.

## Notifications (Stage 6)

Push notifications on phones and computers, from Lewis's request on 27 November 2026.

- Each person turns notifications on for each device in Settings. Each kind has its own on/off switch, and all are on by default.
- The four kinds:
  1. **Sunday reminder**, 3 hours before the reveal (10am Brisbane time), only to people who haven't picked a song yet: "Don’t forget to submit your song of the week before 1pm today :)"
  2. **The reveal**, to everyone, at the reveal time: "They’re out! Come and see what songs your friends have been loving this week"
  3. **Friend request**: "Sam sent you a friend request"
  4. **Request accepted**: "Sam accepted your friend request"
- Tapping a notification opens the right page: the song picker, the Feed's reveal, People, or the friend's profile.
- On iPhone, notifications only work after Radia has been added to the Home Screen and opened from there (iOS 16.4 or later). Settings explains this.
- The weekly notifications are timed from the reveal setting in `src/config.ts`, so they move with it.
  - A timer in the database (Supabase Cron) asks the app every 15 minutes whether anything is due.
  - Vercel's free timers can run up to an hour late, so they aren't used.
- No new accounts or services are needed. A script generates the notification keys and keeps them in each Supabase project's Vault, never in the code.
  - `npm run notifications:setup` sets up the test project.
  - `npm run notifications:setup -- --live --site https://radia-omega.vercel.app` sets up live and turns on its timer.
  - `npm run test:notifications` checks the weekly notifications against the local app.

## Pages (phone-first)

Design for a phone screen about 390px wide first. It should still look fine on desktop.

1. **Login / Sign up.** The password fields have a show/hide eye icon. Sign-up asks only for a name, email and password. Someone who arrives through a QR code or link sees who invited them, and is connected once they've signed up.
2. **Home, the stereo countdown.** This is the landing page after login.
   - A retro portable stereo/radio illustration, built in SVG or CSS and based on Lewis's sketch: carry handle, two dials and buttons on top, a big oval speaker window in the centre with "COUNT" above and "DOWN" below the time, and "Radia" written in script on the front. Don't include any real brand name.
   - The countdown runs live in large red digits inside the oval (days, hours, minutes, seconds) to the next Sunday 1pm reveal.
   - Tapping the centre oval opens the song picker.
   - Show the user's current pick for the upcoming week, if they have one, with an option to change it.
3. **Song picker.**
   - A search bar that searches Spotify as you type, with a short debounce.
   - Results show album cover, song and artist.
   - Tapping a result shows a confirm screen with an optional caption (limit about 150 characters). Saving creates or updates the user's pick for the upcoming week.
4. **Feed.**
   - The most recent revealed week from everyone you're friends with or share a group with, as one combined, Instagram-style vertical scroll of posts. Each person appears only once.
   - Each post has:
     - the user's name and avatar at the top;
     - small coloured tags for the groups you share with that person;
     - a large album cover;
     - the song title and artist;
     - the caption;
     - an "Open in Spotify" button.
   - Before the very first reveal, show a friendly empty state.
5. **People** (the planet icon).
   - Friend requests waiting for you, at the top, with Accept and Decline.
   - A search box to find people by name and send them a friend request.
   - Your personal code and QR code.
   - Your friends and your groups. Each group shows its members, code and QR code.
   - Buttons to create a group, join a group with a code, and add a friend with a code.
   - Tapping a person opens their profile.
6. **Profile** (yours, or that of someone you're connected to). Shows the avatar (their photo, or a letter initial if they haven't added one), the display name, and a grid of past revealed picks, newest first. Your own profile has a link to settings and log out. A friend's profile has an option to unfriend them. A group-mate's profile has an "Add friend" button, which sends a friend request.
7. **Settings.** Your photo, your name, notifications and log out. The notifications section has:
   - a button to turn them on (or off) for this device;
   - a switch for each kind;
   - a test button.

### Bottom navigation bar

Keep the three-icon bar from Lewis's old designs:
- music note → Feed
- house → Home (countdown)
- planet → People, with a dot when a friend request is waiting

Put the user's avatar in the top-right corner. It opens their profile.

### Visual style

- A purple palette: deep violet backgrounds, lighter lilac accents, white text.
- Red countdown digits.
- Rounded cards.
- Playful, but clean and uncluttered.
- Lewis has older designs for reference. Ask him for images if you need them.

## Data (starting point)

- `profiles`: `id` (the auth user), `display_name`, `avatar_url`, `created_at`.
- `picks`: `id`, `user_id`, `reveal_at` (timestamptz), `spotify_track_id`, `track_name`, `artist_name`, `album_name`, `album_art_url`, `spotify_url`, `caption`, `created_at`, `updated_at`. There must be only one pick per user per `reveal_at`.
- `comments` (Stage 2): `id`, `pick_id`, `user_id`, `body`, `created_at`.
- Friends and groups (Stage 3):
  - a personal code for each user, readable only by that user;
  - `friendships`: `user_id`, `friend_id`, `created_at`. Friendships are always mutual;
  - `groups`: `id`, `name`, `colour`, `invite_code`, `created_by`, `created_at`;
  - `group_members`: `group_id`, `user_id`, `joined_at`;
  - one settings record holding the owner account and the auto-friend switch.
- Friend requests (Stage 5): `friend_requests`: `from_id`, `to_id`, `created_at`. There's at most one per pair. A request is removed once it's accepted, declined or cancelled, or once the two people become friends some other way.
- Notifications (Stage 6):
  - `push_subscriptions`: one row per device that has notifications turned on (`endpoint`, `user_id`, `p256dh`, `auth`);
  - `notification_settings`: one row per user, with a switch for each kind;
  - `sent_notifications`: a record of the weekly notifications already sent (`kind`, `reveal_at`), so each one goes out only once.

## Build plan

Work through these in order. Each stage should end with something Lewis can click through on his phone.

### Stage 0: setup (done)
1. Check that Git and Node.js (LTS) are installed. Help install anything that's missing.
2. Scaffold the Next.js app. Set up Git, and publish to a new private GitHub repo.
3. Walk Lewis through creating a Supabase project and a Spotify developer app. Put the keys in `.env.local`.
4. **Spotify test:** a tiny server route that searches a song with Client Credentials and returns the results. Confirm with Lewis before moving on.

### Stage 1: core loop, the first usable version (done)
1. Sign up (with invite code), login and logout.
2. The database tables and row-level security rules above.
3. Home stereo countdown page.
4. Song picker: search, choose, caption, save, and edit.
5. Feed of the latest revealed week.
6. People list and profiles with past picks.
7. Deploy to Vercel. Lewis tests it on his phone and shares the link with friends.

To test reveals without waiting a week, add a development-only way to simulate the reveal time. It must never be enabled in production.

### Stage 2: social (done)
1. Comments on posts.
2. Profile picture upload (Supabase Storage).

### Stage 3: friends and groups, from the first round of invites (done)
1. Show/hide password toggle on the login and sign-up screens.
2. Database: personal codes, friendships, groups, the owner setting, and the new visibility rules. Test them with stranger, friend and same-group accounts.
3. Sign-up with a group or personal code, the `/add/CODE` and `/join/CODE` links, and automatic friending of the owner.
4. The new People page, group pages, unfriending and leaving groups.
5. Coloured group tags on the Feed.
6. Rolling out: build and test all of this on the test Supabase project first. Apply it to the live project only after Lewis has checked it. Don't delete any existing picks or accounts.

### Stage 4: polish
1. 30-second song previews on posts. Spotify likely no longer provides these, so use the iTunes Search API to match by track and artist. (Done.)
2. Make it installable on a phone home screen (web app manifest and icons) so it opens full-screen like an app. (Done.)
3. Optional Google sign-in: skipped (Lewis decided on 27 November 2026).
4. Animations and visual polish on the stereo countdown and the reveal moment. (Done.)

### Stage 5: finding friends by name, from Lewis's feedback (27 November 2026) (done)
1. Database: friend requests, the name search, and current profile photos visible to everyone signed in (for search results and requests). Test them with stranger, friend and same-group accounts.
2. A search box on the People page, with an "Add friend" button on each result.
3. An "Add friend" button on group-mates' profiles.
4. A "Friend requests" section at the top of People, with Accept and Decline, and a dot on the planet icon when a request is waiting.
5. Rolling out: build and test all of this on the test Supabase project first. Apply it to the live project only after Lewis has checked it. Don't delete any existing picks or accounts.

### Stage 6: notifications, from Lewis's request (27 November 2026) (done)
1. Database: device subscriptions, notification settings, the record of weekly notifications sent, the keys in Vault, and the 15-minute timer. Test them on the test project.
2. Settings: a notifications section with a button to turn them on for this device, a switch for each kind, a test notification, and the iPhone Home Screen hint.
3. Friend request and request-accepted notifications.
4. The Sunday reminder and the reveal notification.
5. Rolling out: build and test all of this on the test Supabase project first. Apply it to the live project only after Lewis has checked it. Don't delete any existing picks or accounts. (For this stage, Lewis said to put it live without waiting for his check.)

### Stage 7: open sign-up, from Lewis's request (27 November 2026)
1. Sign-up without a code, keeping one account per email address. Invite links still connect people once they've signed up.
2. Rolling out: this changes only the app, not the database. Lewis checks it on the test version first, then it goes live.

## Out of scope for now

Following, group chat or messaging, native iOS/Android apps, the BeReal "post to see" rule, Spotify user login, and a setting to hide from search.

## Next.js notes for Claude

@AGENTS.md
