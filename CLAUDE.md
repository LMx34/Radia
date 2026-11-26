# Radia: project brief

Radia is a "song of the week" web app for a private group of friends. Each week, everyone picks one song. All picks are revealed at the same time every Sunday at 1pm Brisbane time, and they stay visible all week so the group can talk about them. Think BeReal, but for music.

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
- **Spotify Web API** for song search and album artwork, called only from the server using the Client Credentials flow. Users never log into Spotify.
- **Vercel** for hosting, connected to the GitHub repo. Use the free tier.
- Secrets (Spotify client secret, Supabase keys, invite code) go in `.env.local`. They must never be committed. Check `.gitignore` covers this before the first commit.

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
- At the reveal, the picks lock and become visible to everyone. They stay visible on the Feed until the next reveal replaces them.
- Users who didn't pick simply don't appear that week.
- **Hiding unrevealed picks must be enforced in the database**, using Supabase row-level security based on the reveal time. Hiding them only in the page code isn't enough. Nobody may read another user's pick before its reveal time.
- Everyone in the app can see everyone. There is no friends system.

## Sign-up and privacy

- Sign up with email, password and display name, plus a group **invite code** that must match `INVITE_CODE` in the environment. This keeps strangers out.
- Users must be logged in to see any page except login and sign-up.

## Pages (phone-first)

Design for a phone screen about 390px wide first. It should still look fine on desktop.

1. **Login / Sign up.**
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
   - The most recent revealed week, as an Instagram-style vertical scroll of posts.
   - Each post has:
     - the user's name and avatar at the top;
     - a large album cover;
     - the song title and artist;
     - the caption;
     - an "Open in Spotify" button.
   - Before the very first reveal, show a friendly empty state.
5. **People.** A list of everyone in the app. Tapping a person opens their profile.
6. **Profile** (yours and other people's). Shows the avatar (a letter initial until uploads exist), the display name, and a grid of past revealed picks, newest first. Your own profile has a link to settings and log out.

### Bottom navigation bar

Keep the three-icon bar from Lewis's old designs:
- music note → Feed
- house → Home (countdown)
- planet → People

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

## Build plan

Work through these in order. Each stage should end with something Lewis can click through on his phone.

### Stage 0: setup
1. Check that Git and Node.js (LTS) are installed. Help install anything that's missing.
2. Scaffold the Next.js app. Set up Git, and publish to a new private GitHub repo.
3. Walk Lewis through creating a Supabase project and a Spotify developer app. Put the keys in `.env.local`.
4. **Spotify test:** a tiny server route that searches a song with Client Credentials and returns the results. Confirm with Lewis before moving on.

### Stage 1: core loop (the first usable version)
1. Sign up (with invite code), login and logout.
2. The database tables and row-level security rules above.
3. Home stereo countdown page.
4. Song picker: search, choose, caption, save, and edit.
5. Feed of the latest revealed week.
6. People list and profiles with past picks.
7. Deploy to Vercel. Lewis tests it on his phone and shares the link with friends.

To test reveals without waiting a week, add a development-only way to simulate the reveal time. It must never be enabled in production.

### Stage 2: social
1. Comments on posts.
2. Profile picture upload (Supabase Storage).

### Stage 3: polish
1. 30-second song previews on posts. Spotify likely no longer provides these, so use the iTunes Search API to match by track and artist.
2. Make it installable on a phone home screen (web app manifest and icons) so it opens full-screen like an app.
3. Optional Google sign-in.
4. Animations and visual polish on the stereo countdown and the reveal moment.

## Out of scope for now

Friend requests and following, native iOS/Android apps, public sign-up, the BeReal "post to see" rule, and Spotify user login.

## Next.js notes for Claude

@AGENTS.md
