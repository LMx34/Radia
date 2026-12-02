---
paths:
  - "scripts/**"
  - ".review-tests/**"
---

# Testing

## Where the tests live

All tests are in `scripts/tests/`, one folder per kind:

- `database/rules.mjs`: `npm run test:db`.
- `browser/`: `npm run test:browser`. `run.mjs` runs them, `edge-kit.mjs` is the shared kit, and each `*-flow` or `*-check` file is one walk-through.
- `logic/`: small checks of single `src` files (`test:time`, `test:device`, `test:previews`, `test:colours`).
- `notifications/notifications.mjs`: `npm run test:notifications`.

Scripts that aren't tests live beside it in `scripts/setup/`, `scripts/maintenance/` and `scripts/lib/`.

## Database rules

- **`npm run test:db`** checks the database rules with temporary accounts, on the test project.
- **Cases.** Every visibility rule needs cases for a stranger, a friend and a group-mate.

## Browser walk-throughs

`npm run test:browser` runs walk-throughs in headless Microsoft Edge, with temporary accounts.

- **Setup.** It runs against the local app and the test project, so it needs `npm run dev` running.
- **Screenshots** go to `.browser-shots/`.
- **One at a time.** `npm run test:browser -- <name>` runs a single walk-through. All of them take about 20 minutes.
- **The setup window.** The kit presses the first-run setup's "Not now" for every walk-through except the setup's own (`firstRun: true`).
- **The walk-throughs:**
  - `setup-flow` pretends to be iPhones, Android phones and in-app browsers;
  - `likes-flow` covers likes and the slide-up sheet, including a like that fails to save;
  - `comments-flow` covers comments in the sheet and on a post's own page, including a failed save and a shorter, keyboard-sized screen;
  - `resume-flow` pretends to be the Home Screen app;
  - `lock-ins-flow` checks "who's locked in" on a group's page, People and Home (every wording of Home's line), including that no song ever reaches the page, and pulling down to refresh;
  - `pick-flow` and `friend-requests-flow` check keyboard behaviour by shrinking the screen on a pretend touch screen.
- **`--live`** runs only the ones that are safe on the live site. 

## Other checks

- **`npm run test:device`** checks how devices and browsers are told apart (`src/features/first-run/device.ts`).
- **The rest:** `npm run test:notifications`, `npm run test:time` and `npm run test:previews`.

## Things to know

- **The test database is shared,** so two people running `test:db` or the full `test:browser` at once can trip each other up. If a check fails oddly, run it again.
- **Demo data.** The test project has demo accounts ("Sam (demo)", "Alex (demo)", "Jordan (demo)", "Riley (demo)", "Casey (demo)") and the "Radia Demo" group. Don't delete them.
- **The code-reviewer's tests** stay in `.review-tests/`. Move any marked "worth keeping" into the matching `scripts/tests/` folder only if the person you're working with agrees.
