---
paths:
  - "src/app/(app)/page.tsx"
  - "src/app/(app)/pick/**"
  - "src/app/api/search/**"
  - "src/features/stereo/**"
  - "src/features/mix/cd*"
  - "src/features/navigation/home-*.tsx"
  - "src/features/pick/**"
  - "src/features/reveal/banner.tsx"
  - "src/features/reveal/clock.ts"
  - "src/features/reveal/times.ts"
  - "src/features/reveal/weekly-time.ts"
  - "src/config.ts"
  - "scripts/tests/logic/song-previews.mjs"
  - "scripts/tests/logic/weekly-time.mjs"
  - "src/lib/music/**"
  - "src/app/api/previews/**"
  - "scripts/tests/unit/music/**"
---

# Home and the song picker

## Home: the stereo countdown

This is the landing page after login.

- **Its own header** (`src/features/navigation/home-header.tsx`), in one row with everything on the same centre line. Every other page keeps the layout's header: "Radia" on the left and a 36px avatar. It hides while Home's is showing (`hide-site-header.tsx`). Next keeps pages you've just left on the page, hidden, so never hide things with a page-wide CSS rule such as `:has()`: it would go on applying after you leave Home.
  - **Left: the Midweek Mix CD** (80px, `src/features/mix/cd.tsx`), a link to the mix. It looks like a real CD (a rim, faint rings, a shine, a silver band, a see-through ring and a centre hole cut right through), with masking tape saying "Midweek Mix" in Permanent Marker, at about −7°, whose top edge runs through the middle of the hole.
    - **Open** (the current prompt's `opens_at` to `closes_at`, so Tuesday 00:00 to Thursday 23:59:59 Brisbane time): a rainbow shimmer and a glow that pulses every 3.2s (still for "reduce motion"). **Closed**, or no prompt yet: silver, with a slight shadow. `mixState` in `src/features/mix/state.ts` decides, and the CD turns silver by itself if Home is on screen when the mix closes. While loading, or if the prompt can't be read, it shows silver.
    - Its sizes are one block in `src/features/mix/cd-sizes.ts`, to tune by hand like the stereo's; the tape's height on the disc is worked out from them. The tests check how the sizes relate, not the numbers.
    - It opens the Midweek Mix pop-out at `/mix` (`src/features/mix/popout.tsx` and `screen.tsx`; the full rules are in `docs/specs/midweek-mix.md`).
  - **Middle: "Radia"** in Damion. Tapping it scrolls Home back to the top if it's scrolled down at all, otherwise refreshes it with pull to refresh's dial (`requestRefresh` in `src/components/pull-to-refresh.tsx`).
  - **Right: your avatar,** 48px, opening your profile.
- **The stereo.** A retro portable stereo in SVG, in the Mauve dusk design with the bigger countdown (`docs/design/stereo-option-d.svg`):
  - a black-plum body with rose-gold trim, a carry handle and rivets;
  - two knurled knobs with lilac pointers, a dial window showing MON–SUN (SUN in rose) and four rose-gold keys;
  - a big oval speaker with a smoked-glass display, with "COUNT" above and "DOWN" below the time;
  - "Radia" in script on the front.
  - No real brand names.
- **The countdown.** Two lines on the oval's display, counting down to the next reveal:
  - the days on their own small line: "3 DAYS", "1 DAY", "TODAY" on reveal day, or "TOMORROW" when it's under a day away but still the day before, so Saturday afternoon and evening (`describeDaysLeft` in `src/features/reveal/weekly-time.ts`);
  - hours:minutes:seconds in large rose digits (about 29px on a phone), with faint "88:88:88" segments behind them.
  - It's drawn in the drawing's own units (`src/features/stereo/countdown.tsx`), so it lines up with the reference.
- **Sizes and fonts** are all in `src/features/stereo/sizes.ts` (`STEREO`): the stereo's width on screen, the oval, the glass, and every piece of lettering (the countdown's lines, "ARE IN!", "Radia", RD-07, the dial's days and ON AIR).
  - Everything else is worked out from them in that file, so it follows:
    - the tap area, the grille, the shadow, the crescent, the on-air light and the sparkles move with the oval;
    - the countdown's lines are measured from the oval's middle, and the digits stay centred and keep their shape when their size changes.
  - Change sizes there, never as numbers in the drawing.
  - `scripts/tests/unit/stereo/` checks that every number in the block changes the stereo, that the tap area always matches the oval, and what the stereo does with the clock. These tests don't pin exact sizes, so they still pass after the sizes are tuned.
- **Animations.**
  - The lilac needle moves across the week (MON to SUN), and the knob pointers tick.
  - The "on air" light glows lilac once you've picked, and is dark until then.
  - The stereo shakes in the last 10 seconds, then celebrates at zero ("THE PICKS ARE IN!").
  - All of them respect "reduce motion".
- **Tapping the oval** opens the song picker.
- **Under the stereo:** "What’s your song of the week?".
  - Then the next reveal's time, and how many of your friends have locked in, such as "3 of your friends have locked in their song of the week!", or a nudge to be the first (`src/features/lock-ins/friends-line.tsx`; see the friends and groups rules).
- **Pull down to refresh** brings the page up to date, such as who's locked in.
- **Your current pick** for the upcoming week, with its preview and a way to change it.
- **No scrolling.** On a 390×844 iPhone in the Home Screen app, Home fits without scrolling for someone with friends, with no pick, or a pick with a caption of up to one line. Keep it that way: the gaps are already tight, and the CD wallet will later sit further down.
- **After a reveal,** a banner links to the Feed's reveal until this device has seen it.

## The song picker

- **Search.** Spotify search runs as you type (at least 2 letters), with a short delay. Results show the album cover, song and artist, with a small "E" beside explicit songs (otherwise an explicit and a clean version look the same). The confirm screen and your current pick show it too.
- **Listening first.** Each result has a small preview button beside it (not inside the row's choose button), and the confirm screen has one beside the chosen song. Search results have no previews of their own, so these play `/api/previews/song/<Spotify ID>?from=itunes`, then `?from=deezer` (`songPreviewSources`). That route (logged in only) asks `findPreviewsFor(userId, id)` (the person's own Spotify token; 404 if they aren't connected) and redirects to Apple's preview or a fresh Deezer one, keeping each person's lookup of a song (even one still on its way) on the server for 10 minutes, or 1 minute if it found no Apple preview (iTunes may just have been busy), so the fallback, replays and double taps don't ask iTunes again (about 20 calls a minute). Nothing is looked up until someone taps play. The Midweek Mix's results don't have them.
- **Confirming.** Tapping a result opens a confirm screen with an optional caption (up to 150 characters).
- **Saving** creates or updates the pick for the upcoming week, and looks up its preview.

## Spotify (2026 rules)

- **The app.** The app owner needs Spotify Premium, and the app is in Development Mode.
- **Server only.** Calls are made only from the server, and only ever with the person's own access token (see "Searching as the person" below). Radia has no Spotify keys of its own for search (Ben, 19 December 2026).
- **Limits.** Search returns at most 10 results per request.
- **Changing APIs.** Some endpoints and fields have been removed, so check the current docs rather than relying on memory.
- **One Spotify app per site,** the OAuth app people connect to (`SPOTIFY_OAUTH_*`, see "Connecting Spotify"). The older search-only apps' keys (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`) are no longer read.

## Connecting Spotify (`src/features/spotify/`)

People can connect their own Spotify account (December 2026), so later features can use their listening (recently played, top tracks, playing now, saved albums) and make playlists. Song search and the lookup when saving also use it (see "Searching as the person").

- **The switch.** On only when `SPOTIFY_OAUTH_ENABLED` is `"true"` and `SPOTIFY_OAUTH_CLIENT_ID`, `SPOTIFY_OAUTH_CLIENT_SECRET`, `SPOTIFY_OAUTH_REDIRECT_URI` and `SPOTIFY_TOKEN_KEY` (32 bytes, base64) are set (`spotifyOAuthSettings()`). Off, nothing shows and the routes answer 404. It stays off on the live site while the Spotify app is on the Personal tier (5 named users, Premium needed).
- **The flow.** Authorization Code with the client secret (Radia's server keeps it). `/api/spotify/connect?next=<path>` keeps a random state and the page to return to in a signed, httpOnly, 10-minute cookie, then goes to Spotify. `/api/spotify/callback` checks the state, swaps the code, reads `/v1/me` (no scope needed; only the ID, name and images), and saves the connection. It goes back with `spotify=connected|denied|taken|not-allowed|error`, always with relative redirects (Next.js reports `127.0.0.1` as `localhost`, and the login cookie must stay on the same host).
- **Permissions asked for:** `user-read-recently-played`, `user-top-read`, `user-read-currently-playing`, `user-library-read`, `playlist-modify-private`, `playlist-modify-public`, since December 2026 `playlist-read-private` (connections made before it are asked to reconnect where playlists show), and since 18 December 2026 `ugc-image-upload`, for a playlist's cover (asked for only where the cover would be) (`SPOTIFY_SCOPES`). Playlists are made with `POST /me/playlists` and filled at `/playlists/{id}/items` (not `/tracks`, since February 2026).
- **Tokens** are stored encrypted in `spotify_connections` (see `.claude/rules/database.md`). `getSpotifyAccessToken(userId)` refreshes when less than a minute is left, keeps a new refresh token only when Spotify sends one, and deletes the connection on `invalid_grant`, which is what happens 6 months after someone connected (Spotify's rule since July 2026). They're then asked again.
- **Asking.** New accounts get `/connect-spotify` straight after choosing their name ("Skip for now" only snoozes Home's prompt). Home's slide-up sheet asks anyone not connected who hasn't chosen "Don't ask again", only on an open where the first-run setup doesn't show; "Not now" lasts until Radia is next opened (at most 12 hours, sessionStorage `radia:spotify:snoozed`). Settings has "Connected as …" with Disconnect, or "Connect Spotify". After connecting, Home says "Spotify connected." once. While connected, your own profile shows a "Spotify connected" pill with Spotify's logo between your name and "Joined …" (`src/features/spotify/profile-badge.tsx`; never on anyone else's profile, as it reads only your own status), and Settings shows the Spotify account's profile picture beside "Connected as …", asked of Spotify each visit and never stored (`src/features/spotify/picture.tsx`; Spotify's logo if there's none). "Open in Spotify" asks anyone not connected to connect first (see the feed rules).
- **Locally,** the redirect address is `http://127.0.0.1:3000/api/spotify/callback` (Spotify refuses `localhost`), so open the dev site at `127.0.0.1`.

### Searching as the person (`src/features/spotify/lookups.ts`)

- **Which keys.** `/api/search`, `savePick` and `submitMixAnswer` get songs through `searchSongsFor(userId, query)` and `getSongFor(userId, id, { previous })`. Spotify is asked only with the person's own access token (`getSpotifyAccess(userId)` in `session.ts`). With their token, Spotify searches their own country's catalogue first, and the calls count against the Spotify OAuth app's developer account rather than the live search app's.
- **Not connected** (Ben, 19 December 2026: Radia's own keys are gone). No connection, the switch off, or a connection Spotify no longer accepts (its refresh refused or its tokens undecryptable, which removes it) throws `SpotifyNotConnectedError`, asking nobody:
  - `/api/search` answers 403 `{ error: "Connect your Spotify to search for songs.", needsSpotify: true }`;
  - `savePick` and `submitMixAnswer` save nothing and return `{ error: "Connect your Spotify to pick a song.", needsSpotify: true }` (a caption-only change too, as the song is looked up again);
  - `/api/previews/song/<id>` answers 404;
  - the search (picker and Midweek Mix) shows "Connect your Spotify to search for songs." and a "Connect Spotify" button (`/api/spotify/connect?next=<this page>`) in place of the box, or "Song search isn’t available right now." with the switch off (`songSearchAccess` in `src/features/pick/search-access.ts`). A 403 or a save with `needsSpotify` switches to the connect view.
- **Any other failure** (a refresh's network error, 429 or 5xx, or Spotify failing a call made with their token) is the usual message ("Search isn’t working right now…", "Spotify isn’t responding right now…").
- **Recorded** for the admin centre: one server timing per search or save lookup that asks Spotify (`song-search-server` or `song-lookup-server`; none when not connected) with `user` and any reason as its detail (`MusicError.reason`: 401 → `expired`, 429 `QUOTA_EXCEEDED` → `quota`, other 429 → `rate-limited`, anything else → `error`). Performance's "Spotify lookups" section shows speed and failure rate by source, the share of searches through people's own Spotify (older rows may still say `app`, from Radia's former keys), and failures by reason per day; the Overview shows how many accounts are connected.
- **Previews.** Spotify has no 30-second clips, so previews stay iTunes, then Deezer. A search result's preview is looked up with the person's own token (`findPreviewsFor(userId, id)`).

### Suggestions and playlists in the search (`src/features/spotify/listening*.ts`, `shelf.tsx`)

- **Who.** Only someone connected (and the switch on), on the empty search of the picker and the Midweek Mix. Typing hides it; clearing the box brings it back as it was (the page keeps its state). Not connected, the routes answer 404 and nothing shows.
- **Most played.** Up to 3 songs played most in the 7 days before now, with "N plays" (`topPlayed`): the plays Radia saved (`spotify_plays`, by the hourly job) merged with a live read of the last 50 plays (`/v1/me/player/recently-played`), a play counted once by its time. Ties go to the song played most recently. If the live read fails, the saved plays alone. Fewer than 3 shows fewer; none hides the section. Spotify gives only the last 50 plays, so very heavy listeners can be undercounted between the job's runs.
- **Playlists.** `/v1/me/playlists`, 50 at a time with "Show more", leaving out Spotify's own (owner `spotify`; it won't list their songs). Opening one lists its songs (`/v1/playlists/{id}/items`, 100 at a time) inside the search area, skipping episodes, local files and unplayable songs; a 404 says "Spotify won’t show this playlist’s songs." A connection without `playlist-read-private` gets "Reconnect Spotify to see your playlists" (`/api/spotify/connect?next=<this page>`).
- **Choosing** a suggestion or a playlist song works as a search result does. The form sends `chosenFrom` (`search`, `suggestion` or `playlist`), recorded in `song_choices` for the admin centre.
- **Routes:** `GET /api/spotify/suggestions`, `GET /api/spotify/playlists?offset=N`, `GET /api/spotify/playlists/[id]?offset=N`, and `POST /api/spotify/plays` (the hourly job; the Cron password, no login).
- **Recorded:** `spotify-suggestions-server` and `spotify-playlists-server` timings (`user`, or the failure's reason). Performance's "Spotify lookups" panel shows their load times, their failures by reason, where songs were chosen, and the play-saving job per day.
- **Locally** the hourly job doesn't run by itself (no Vault password or site address); call `POST /api/spotify/plays` with the Cron password to try it.

### Saving the week to Spotify: "Turn into a playlist" (`src/features/spotify/save-week*.ts`, `save-week-section.tsx`, `cover.ts`)

- **Who.** Someone connected (and the switch on), when the week has something to save. On the Feed, right of "This week’s picks", it lists every pick they can see for the latest reveal; on a group's page, right of the group's name, that group's members' picks. Not connected, nothing shows; without `playlist-modify-private`, "Reconnect Spotify to save playlists".
- **The sheet** (Ben, 18 December 2026). "Turn into a playlist" (Spotify's logo) opens Radia's slide-up sheet in two stages, "1 of 2" and "2 of 2", with Back and Next. Closing it forgets what was entered.
  1. **Name and cover.** The name starts as "Radia · 20 Dec 2026" or "<group> · Radia · 20 Dec 2026" (the group name cut to 60 characters), is trimmed, and must be 1 to 100 characters. The cover is Radia's logo (`/icon-512.png`, made into a JPEG the same way when creating) unless "Change cover" picks a JPEG, PNG or WebP ("Use Radia’s logo" goes back to it), which the browser crops to its middle square and turns into a JPEG of at most 256 KB as base64 (Spotify's limit; `cover.ts`). A connection without `ugc-image-upload` (added December 2026) gets "Reconnect Spotify to add a cover" instead, and can still make the playlist, without a cover. A line says the playlist will be public.
  2. **Songs.** The week's songs in the Feed's order, each once, all ticked to start. A filled heart marks a song the person liked on Radia (any pick of it that week). "Select all"/"Deselect all", tap a row to toggle, and "Liked only" (hidden when nothing's liked) hides the other rows without unticking them. "12 of 14 songs", and "Create playlist" is disabled with nothing ticked.
- **The playlist.** A new one every time, in their own Spotify (`POST /v1/me/playlists`, always `public: true`), described "Songs of the week from Radia". The ticked songs the server finds among the ones they can see, in the Feed's order, set with `PUT /v1/playlists/{id}/items` (100) then `POST` in 100s. Then the cover (`PUT /v1/playlists/{id}/images`, `image/jpeg`); if only that fails, the playlist still counts, and the sheet says "Playlist made, but the cover couldn’t be added." It ends with "Open in Spotify" and "Done". Nothing about who picked what goes to Spotify.
- **Why always public** (Ben, 19 December 2026). Spotify's API can't make a truly private playlist: `public: false` only keeps it off the person's profile, and the Spotify app still labels it public and anyone with the link can open it. So the sheet has no private option and always sends `visibility=public`. The server action still accepts `private` (the locked tests cover it), but nothing sends it.
- **Only the latest week.** A page left open over a reveal is told "This week has moved on…". `spotify_week_playlists` (the earlier "one playlist per week, updated on saving again") is no longer read or written.
- **Recorded:** a `spotify-save-week-server` timing (`user` or the failure's reason) and a `spotify_week_saves` row per playlist made (`created` always true now). Performance's "Spotify lookups" panel shows its load times and failures, and "Saved weeks" with the completion rate (people who saved of people connected that week).
- **Not checked yet:** whether Spotify's Personal tier allows the playlist-items and cover write endpoints; try it with a real account.

## The music service (`src/lib/music/`)

- **One interface.** Everything about songs goes through `music` (`service.ts`): `music.search(query, { userToken })` for the picker, `music.findPreviews(id, { userToken })` for a search result's preview, and `music.getSong(id, { previous, userToken })` when saving, all called through `src/features/spotify/lookups.ts`, which gets the person's token. Each needs `userToken`: without one it fails with `MusicError` before asking anything. Nothing else calls Spotify, iTunes or Deezer directly, so providers can be swapped there.
  - **The catalogue** (Spotify) gives search results and a song's details.
  - **The sources** (`[itunesSource, deezerSource]`) add previews and links. They're asked at once, and each value comes from the first source, in order, that gives it. A source that fails counts as finding nothing, so the other's preview is still kept.
- **Stored details.** `picks.music` holds a song's details as versioned JSON. Read and write it only through `SongDetails` (`schema.ts`), which checks every field (each address must be https on its expected host) and upgrades older versions. To change the shape, add a new version there; never edit an old one.
  - Version 2 (December 2026) added `explicit`: whether Spotify marks the song explicit, or null when it isn't known. Version 1 picks are read as null.
  - The older columns (`track_name`, `artist_name`, `preview_url`…) are still written alongside it.
- **Matching** (`matching.ts`, no imports, also used by `npm run test:previews`): the same title (ignoring extras like "Remastered"), at least one artist in common, and a length within a minute (the closest wins).

## Previews (iTunes, then Deezer)

- **Why not Spotify.** Spotify no longer provides 30-second previews.
- **iTunes** (Apple): searched in the Australian store, then the US one. Its addresses don't expire. About 20 calls a minute.
- **Deezer:** looked up by the song's ISRC when Spotify gives one, otherwise searched by artist and title. Its preview addresses are signed and expire, so only the track ID is stored, and `/api/previews/deezer/<id>` (logged in only) redirects to a fresh one. About 50 calls every 5 seconds.
- **Both are kept** when both are found. `previewSourcesForPick(row)` gives the addresses to try (Apple's first), and `PreviewButton` moves on to the next if one won't play.
- **`preview_url`** only ever holds Apple's preview (the database checks it).
- **Older picks.** The one-off backfills that filled in `music` and `explicit` for older picks were deleted on 19 December 2026, with Radia's own Spotify keys. Picks they missed keep `explicit` as null (no "E").

## Timing

- **The reveal.** `REVEAL_SCHEDULE` in `src/config.ts`: Sunday 13:00 Australia/Brisbane.
- **Test mode.** `DEV_REVEAL_EVERY_MINUTES` makes reveals come round every few minutes. It's ignored in production and must never be enabled there.
- **Trying zero.** The countdown reaching zero can only be tried locally in test mode.
