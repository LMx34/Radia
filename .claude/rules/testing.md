---
paths:
  - "scripts/**"
  - ".review-tests/**"
---

# Testing

## Where the tests live

All tests are in `scripts/tests/`, one folder per kind:

- `database/rules.mjs`: `npm run test:db`.
- `logic/`: small checks of single `src` files (`test:time`, `test:device`, `test:previews`, `test:colours`).
- `notifications/notifications.mjs`: `npm run test:notifications`.

Scripts that aren't tests live beside it in `scripts/setup/`, `scripts/maintenance/` and `scripts/lib/`.

## Database rules

- **`npm run test:db`** checks the database rules with temporary accounts, on the test project.
- **Cases.** Every visibility rule needs cases for a stranger, a friend and a group-mate.

## Other checks

- **`npm run test:device`** checks how devices and browsers are told apart (`src/features/first-run/device.ts`).
- **The rest:** `npm run test:notifications`, `npm run test:time` and `npm run test:previews`.

## Things to know

- **The test database is shared,** so two people running `test:db` at once can trip each other up. If a check fails oddly, run it again.
- **Demo data.** The test project has demo accounts ("Sam (demo)", "Alex (demo)", "Jordan (demo)", "Riley (demo)", "Casey (demo)") and the "Radia Demo" group. Don't delete them.
- **The code-reviewer's tests** stay in `.review-tests/`. Move any marked "worth keeping" into the matching `scripts/tests/` folder only if the person you're working with agrees.
