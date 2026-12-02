---
paths:
  - "src/app/(app)/page.tsx"
  - "src/app/(app)/pick/**"
  - "src/app/api/search/**"
  - "src/features/stereo/**"
  - "src/features/pick/**"
  - "src/features/reveal/banner.tsx"
  - "src/features/reveal/clock.ts"
  - "src/features/reveal/times.ts"
  - "src/features/reveal/weekly-time.ts"
  - "src/config.ts"
  - "scripts/tests/logic/song-previews.mjs"
  - "scripts/tests/logic/weekly-time.mjs"
  - "scripts/maintenance/backfill-previews.mjs"
---

# Home and the song picker

## Home: the stereo countdown

This is the landing page after login.

- **The stereo.** A retro portable stereo in SVG, based on Lewis's sketch:
  - a carry handle;
  - two dials and buttons on top;
  - a big oval speaker window, with "COUNT" above and "DOWN" below the time;
  - "Radia" in script on the front.
  - No real brand names.
- **The countdown.** Large red digits in the oval (days, hours, minutes, seconds), counting down to the next reveal.
- **Animations.**
  - The tuning needle moves across the week, and the dial pointers tick.
  - An "on air" light shows once you've picked.
  - The stereo shakes in the last 10 seconds, then celebrates at zero ("THE PICKS ARE IN!").
  - All of them respect "reduce motion".
- **Tapping the oval** opens the song picker.
- **Under the stereo:** "What’s your song of the week?" and, smaller and in italics, "pick a songgg, any songgg".
  - Then the next reveal's time, and how many of your friends have locked in, such as "3 of your friends have locked in their song of the week!", or a nudge to be the first (`src/features/lock-ins/friends-line.tsx`; see the friends and groups rules).
- **Pull down to refresh** brings the page up to date, such as who's locked in.
- **Your current pick** for the upcoming week, with its preview and a way to change it.
- **After a reveal,** a banner links to the Feed's reveal until this device has seen it.

## The song picker

- **Search.** Spotify search runs as you type (at least 2 letters), with a short delay. Results show the album cover, song and artist.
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

## Previews (iTunes)

- **Why iTunes.** Spotify no longer provides 30-second previews.
- **Matching.** Radia finds them on iTunes by title, artist and length, in the Australian store first, then the US one.
- **Rate limit.** iTunes allows about 20 calls a minute. `npm run previews:backfill` fills in missing ones.

## Timing

- **The reveal.** `REVEAL_SCHEDULE` in `src/config.ts`: Sunday 13:00 Australia/Brisbane.
- **Test mode.** `DEV_REVEAL_EVERY_MINUTES` makes reveals come round every few minutes. It's ignored in production and must never be enabled there.
- **Trying zero.** The countdown reaching zero can only be tried locally in test mode.
