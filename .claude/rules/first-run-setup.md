---
paths:
  - "src/features/first-run/**"
  - "src/app/manifest.ts"
  - "src/app/layout.tsx"
  - "src/features/pick/confirm.tsx"
  - "scripts/tests/logic/device.mjs"
---

# First-run setup

A full-screen window on Home, one screen per step, that gets each device to (1) add Radia to its Home Screen and (2) turn on notifications. A new account then gets the walkthrough and the first-song question, once (see "Onboarding").

## Who sees it

A device only ever needs one step at a time.

- **Step 1** shows in a phone's browser. It appears straight after sign-up, and each time Radia is opened there, until it's done.
- **Step 2** shows inside the Home Screen app, or on a computer, while the device has no notifications (off or blocked), unless the account has said "Don’t ask me again".
- **Seeing it again.** Settings → "Show the setup again" opens `/?setup=1`, even on a device that has finished.
- **From the Feed.** The Feed's notifications pill opens it over the Feed in the same way (`<FirstRunSetup force onClose>`), loading its screens only when tapped. See `feed-and-posts.md`.

## Never in the way

- **Not now.** Every screen has a small "Not now" ("Maybe later" on the notifications step). Esc or the back gesture does the same. It lasts until Radia is next opened, at most 12 hours for the Home Screen step and 1 hour for the notifications step (Ben, 29 December 2026).
- **Failures.** If anything goes wrong, the setup quietly stays away.
- **Motion.** It respects "reduce motion".

## Step 1

- **iPhone, in Safari** (Lewis, 14 December 2026).
  - "Add Radia to your Home Screen", then "It opens like an app and tells you when the songs drop. Three taps:".
  - Three big numbered cards, stepping down from left to right with a curved lilac arrow between each, each a copy of what to tap:
    1. Safari's round ⋯ button, then Share. Underneath, "No ⋯? Tap [Share] Share straight away" for iPhones not yet on iOS 26.
    2. The "Add to Home Screen" row of the share sheet ("Scroll down the list to find it").
    3. The top bar of the "Add to Home Screen" sheet, with a ring round the blue "Add" (`IOS_BLUE` in `art.tsx`, Apple's colour, used nowhere else).
  - Then "Then open Radia from your Home Screen and log in once more."
  - It fits a 390×844 screen without scrolling. Check that again after changing it (and at 393×852).
- **iPhone, in another browser** (Chrome, Firefox, Edge…): the opening line "Radia works best from your Home Screen: it opens like an app and can tell you when the songs drop.", a note that they'll log in once more inside the app, then written steps (Share → Add to Home Screen → keep "Open as Web App" on → Add → open Radia and log in).
- **Either way,** "I’ve added it" marks it done in that browser, because the browser can't tell.
- **Android.**
  - Chrome's install offer is caught early by a script in the root layout, and becomes an "Install Radia" button.
  - Written steps are the fallback.
- **In an app's built-in browser:** "Open Radia in Safari" (or Chrome), with "Copy link".

## Step 2

- **What they'll get.** The headline "RADIA WORKS BETTER WITH NOTIFICATIONS ON" (Bebas Neue, "ON" in lilac; it's the `#setup-title` the window focuses), a picture of the reveal notification, then three rows: the Sunday 10am nudge (rose), the 1pm reveal and friend requests and comments (lilac), with the times from `REVEAL_SCHEDULE`. On iPhone, it adds that the phone only asks once. Like step 1 in Safari, it fits a 390×844 screen without scrolling, counting the iPhone's status bar and home bar.
- **Turning them on.** "Turn on notifications" uses the same code as Settings (`src/features/notifications/push-device.ts`), then sends the usual test notification.
- **If they're refused or blocked,** it shows how to allow them (iPhone: Settings → Notifications → Radia), with "Done, check again".
- **The end.** "You’re all set" → Home.

- **The answer is kept on the account,** as `notificationsAnswer` in `profiles.preferences`:
  - `"on"`: turned on, here or in Settings. It doesn't stop step 2 on a device without them: having them on a computer doesn't mean the phone has them.
  - `"later"`: "Maybe later" (or Esc). It never replaces `"declined"`.
  - `"declined"`: "Don’t ask me again", or turning them off for a device in Settings. Stops step 2 and the Feed's pill on every device (Settings → "Show the setup again" still opens it).
- **"I’ve already done this" checks the device.** On saves `"on"` and finishes; otherwise it says "They’re not on for this device yet" and saves nothing.
- **Everyone was asked again** (Ben, 29 December 2026). The older keys, `notificationsSetup` and `notificationsPill`, are still in the database but no longer count. To ask everyone again another time, use a new key in the same way (`admin_notification_stats()` reads it too). Missing or unreadable preferences mean it asks as usual.

## Onboarding: the walkthrough and the first song (Ben, 31 December 2026)

- **Who.** Accounts made from `ONBOARDING_FROM` (`src/config.ts`), once per account, not per device. `onboardingStep` in `onboarding.ts` decides.
- **When.** As soon as the device's step closes, or straight away if it needs none. After "I’ve added it" (or installing), it waits: nothing more shows in that browser on that visit, as they're about to open the app. It never follows "Show the setup again" or the Feed's pill.
- **The walkthrough** (`walkthrough.tsx`, pictures in `walkthrough-art.tsx`): four cards, on the weekly song, the Feed, the Midweek Mix and answering it. "Skip" and the last "Next" go to the question. Esc or Back goes back a card, or skips from the first. The pictures use made-up people and songs only, and none of the mix's own colours (`mix-*`).
- **"Pick your first song"** (`first-song.tsx`): for the upcoming reveal, never the mix. It shares the song picker's search and confirm screen (`src/features/pick/confirm.tsx`), and saves with `saveFirstPick`. It's left out if they already have a pick, or that can't be checked.
- **Progress** is `onboarding` in `profiles.preferences`: `"first-song"` once the walkthrough is over, `"done"` once the question is answered (a pick, or "Not now"). It never goes backwards.
- **Seeing it again.** Settings → "Show the walkthrough" opens `/?walkthrough=1`: the cards only, saving nothing.
- **Double Back.** Chrome closes a window without asking on a second Back with no tap in between, so `window.tsx` puts it back up and treats it as one more Back.

## Progress

- **localStorage:** `radia:setup:home-screen` ("added"), per device, and `radia:onboarded`, the account whose onboarding is over, so Home doesn't ask the server again each visit.
- **sessionStorage:** `radia:setup:snoozed` ("Not now" / "Maybe later") and `radia:setup:just-added` (onboarding waits for the app), per device.
- **Notifications:** whether they're on is read from the device's push subscription. The account's answer to step 2 is in `profiles.preferences`.

## Testing

- **How it was tested.** By pretending to be iPhones, Android phones and in-app browsers in a desktop browser. Real phones may still behave differently.
