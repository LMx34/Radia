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
  - "scripts/maintenance/backfill-music.mjs"
  - "src/lib/music/**"
  - "src/app/api/previews/**"
  - "src/features/previews/**"
  - "scripts/tests/unit/music/**"
---

# Home and the song picker

## Home: the stereo countdown

This is the landing page after login.

- **Its own header** (`src/features/navigation/home-header.tsx`), in one row with everything on the same centre line. Every other page keeps the layout's header: "Radia" on the left and a 36px avatar. It hides while Home's is showing (`hide-site-header.tsx`). Next keeps pages you've just left on the page, hidden, so never hide things with a page-wide CSS rule such as `:has()`: it would go on applying after you leave Home.
  - **Left: the Midweek Mix CD** (80px, `src/features/mix/cd.tsx`), a link to the mix. It looks like a real CD (a rim, faint rings, a shine, a silver band, a see-through ring and a centre hole cut right through), with masking tape saying "Midweek Mix" in Permanent Marker, at about −7°, whose top edge runs through the middle of the hole.
    - **Open** (the current prompt's `opens_at` to `closes_at`, so Tuesday 00:00 to Friday 23:59:59 Brisbane time): a rainbow shimmer and a glow that pulses every 3.2s (still for "reduce motion"). **Closed**, or no prompt yet: silver, with a slight shadow. `mixState` in `src/features/mix/state.ts` decides, and the CD turns silver by itself if Home is on screen when the mix closes. While loading, or if the prompt can't be read, it shows silver.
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
- **Listening first.** Each result has a small preview button beside it (not inside the row's choose button), and the confirm screen has one beside the chosen song. Search results have no previews of their own, so these play `/api/previews/song/<Spotify ID>?from=itunes`, then `?from=deezer` (`songPreviewSources`). That route (logged in only) asks `music.findPreviews(id)` and redirects to Apple's preview or a fresh Deezer one, keeping each song's lookup (even one still on its way) on the server for 10 minutes, or 1 minute if it found no Apple preview (iTunes may just have been busy), so the fallback, replays and double taps don't ask iTunes again (about 20 calls a minute). Nothing is looked up until someone taps play. The Midweek Mix's results have them too, so you can listen before choosing your answer (the selected song keeps its button, beside its tick).
- **Confirming.** Tapping a result opens a confirm screen with an optional caption (up to 150 characters).
- **Saving** creates or updates the pick for the upcoming week, and looks up its preview.

## Spotify (2026 rules)

- **The app.** The app owner needs Spotify Premium, and the app is in Development Mode.
- **Server only.** Calls are made only from the server, with Client Credentials.
- **Limits.** Search returns at most 10 results per request.
- **Changing APIs.** Some endpoints and fields have been removed, so check the current docs rather than relying on memory.
- **Two Spotify apps.**
  - Live: its keys are only in Vercel's Production settings.
  - "Radia Test": its keys are in `.env.development.local` and Vercel's Preview settings.

## The music service (`src/lib/music/`)

- **One interface.** Everything about songs goes through `music` (`service.ts`): `music.search(query)` for the picker, `music.findPreviews(id)` for a search result's preview, and `music.getSong(id, { previous })` when saving. Nothing else calls Spotify, iTunes or Deezer directly, so providers can be swapped there.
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
- **Both are kept** when both are found. `previewSourcesForPick(row)` gives the addresses to try (Apple's first), and the player (`src/features/previews/player.ts`) moves on to the next if one won't play.
- **`preview_url`** only ever holds Apple's preview (the database checks it).
- **Older picks.** `npm run music:backfill` fills in `music` for picks without it (test project by default; a co-owner runs it with `--live`). It never changes the other columns.
  - `npm run explicit:backfill` fills in `explicit` for picks whose details don't say yet, asking Spotify a second apart. It prints counts only, changes nothing but `music`, and skips a pick whose song has changed meanwhile (test project by default; a co-owner runs it with `--live`).

## Timing

- **The reveal.** `REVEAL_SCHEDULE` in `src/config.ts`: Sunday 13:00 Australia/Brisbane.
- **Test mode.** `DEV_REVEAL_EVERY_MINUTES` makes reveals come round every few minutes. It's ignored in production and must never be enabled there.
- **Trying zero.** The countdown reaching zero can only be tried locally in test mode.
