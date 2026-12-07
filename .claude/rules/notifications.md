---
paths:
  - "src/features/notifications/**"
  - "src/app/api/notifications/**"
  - "src/app/(app)/settings/**"
  - "src/features/settings/**"
  - "scripts/setup/notifications.mjs"
  - "scripts/tests/notifications/notifications.mjs"
  - "public/sw.js"
  - "src/config.ts"
---

# Notifications

Web Push, with the `web-push` library.

## The five kinds

| Kind | When, and to whom | Text | Tapping it opens |
|---|---|---|---|
| Sunday reminder | 3 hours before the reveal (10am Brisbane), only to people who haven't picked | "Don’t forget to submit your song of the week before 1pm today :)" | The song picker |
| The reveal | At the reveal, to everyone | "They’re out! Come and see what songs your friends have been loving this week" | The Feed's reveal |
| Friend request | When one is sent | "Sam sent you a friend request" | People |
| Request accepted | When one is accepted | "Sam accepted your friend request" | The friend's profile |
| Comment | When someone comments on your song, to its owner only (never about your own comments) | "Sam commented on your song: [the start of the comment]" | The post's page |

## Comments

- **When.** As the comment is saved (`postComment`), not by the timer, and after the person commenting has their reply, so it never slows them down. If the pick's owner can't be looked up or the notification can't be sent, the comment still stands.
- **The start of the comment** is on one line (spaces and line breaks become one space), whole up to 40 characters, or its first 40 and "…". An emoji, a flag or an accented letter counts as one character and is never cut.
- **Stacking.** Each comment has its own tag (`comment-<comment id>`), so several stay on the phone rather than replacing each other.
- **Privacy.** The pick's owner is looked up with the commenter's own login, so row-level security still applies. Comments are only possible after the reveal, so this never points at an unrevealed pick.
- **The switch** is "Comments on your song" (Lewis's wording, 7 December 2026), `notification_settings.comment`.

## Switches

- **Turning them on.** Each person turns notifications on per device, in the first-run setup or in Settings. Both use `src/features/notifications/push-device.ts`.
- **Kinds.** Each kind has its own switch, and all are on by default.
- **Settings** has the device button, the switches, a test button and the iPhone hint.
- **On iPhone,** notifications only work once Radia has been added to the Home Screen and opened from there (iOS 16.4 or later).

## Timing

- **Where it comes from.** The weekly notifications are timed from `REVEAL_SCHEDULE` in `src/config.ts`, so they move with it. The reminder's 3 hours is `REMINDER_HOURS_BEFORE_REVEAL`.
- **The timer.** Supabase Cron asks the app (`/api/notifications/scheduled`) every 15 minutes whether anything is due.
  - Vercel's free timers can run up to an hour late, so they aren't used.
- **Only once.** Each weekly notification is recorded in `sent_notifications` when it's sent, so it goes out only once.

## Keys

- **Where they live.** The keys are kept only in each Supabase project's Vault, never in the code.
- **Test.** `npm run notifications:setup` sets up the test project. Its timer runs but calls nothing, because the test project has no site address.
- **Live.** It has already been set up. Running the setup again changes nothing, and it never replaces the keys, because replacing them would stop every device's notifications.
