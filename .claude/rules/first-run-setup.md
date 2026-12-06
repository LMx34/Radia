---
paths:
  - "src/features/first-run/**"
  - "src/app/manifest.ts"
  - "src/app/layout.tsx"
  - "scripts/tests/logic/device.mjs"
---

# First-run setup

A full-screen window on Home, one screen per step, that gets each device to (1) add Radia to its Home Screen and (2) turn on notifications. There's no tour of the rest of the app.

## Who sees it

A device only ever needs one step at a time.

- **Step 1** shows in a phone's browser. It appears straight after sign-up, and each time Radia is opened there, until it's done.
- **Step 2** shows inside the Home Screen app, or on a computer, while the device has no notifications.
- **Seeing it again.** Settings → "Show the setup again" opens `/?setup=1`, even on a device that has finished.

## Never in the way

- **Not now.** Every screen has a small "Not now". Esc or the back gesture does the same. It lasts until Radia is next opened, at most 12 hours.
- **Failures.** If anything goes wrong, the setup quietly stays away.
- **Motion.** It respects "reduce motion".

## Step 1

- **iPhone.**
  - The opening line: "Radia works best from your Home Screen: it opens like an app and can tell you when the songs drop."
  - Then a note that they'll log in once more inside the app, because it doesn't share Safari's login.
  - Then illustrated steps: ⋯ → Share → Add to Home Screen → keep "Open as Web App" on → Add → open Radia from the Home Screen and log in.
  - "I’ve added it" marks it done in that browser, because Safari can't tell.
- **Android.**
  - Chrome's install offer is caught early by a script in the root layout, and becomes an "Install Radia" button.
  - Written steps are the fallback.
- **In an app's built-in browser:** "Open Radia in Safari" (or Chrome), with "Copy link".

## Step 2

- **What they'll get.** It explains the Sunday 10am reminder, the 1pm reveal and friend requests. On iPhone, it adds that the phone only asks once.
- **Turning them on.** "Turn on notifications" uses the same code as Settings (`src/features/notifications/push-device.ts`), then sends the usual test notification.
- **If they're refused or blocked,** it shows how to allow them (iPhone: Settings → Notifications → Radia), with "Done, check again".
- **The end.** "You’re all set" → Home.

- **The answer is kept on the account.** Turning notifications on, or "I’ve already done this", saves `notificationsSetup: "done"` in `profiles.preferences`; "Don’t ask me again" saves `"declined"`. Either stops step 2 on every device (Settings → "Show the setup again" still opens it). "Maybe later" (the step's "Not now") saves nothing. Missing or unreadable preferences mean it asks as usual.

## Progress

- **localStorage:** `radia:setup:home-screen` ("added"), per device.
- **sessionStorage:** `radia:setup:snoozed` ("Not now" / "Maybe later"), per device.
- **Notifications:** whether they're on is read from the device's push subscription. The account's answer to step 2 is in `profiles.preferences`.

## Testing

- **How it was tested.** By pretending to be iPhones, Android phones and in-app browsers in a desktop browser. Real phones may still behave differently.
