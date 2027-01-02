## What changed

<!-- In plain language: what's different for someone using Radia? -->

## How to try it

<!-- Steps on this pull request's Vercel preview (it uses the test database), or locally. -->

## Database

- [ ] No database change
- [ ] Includes a migration (applied to the test project only). 

## Checks run

<!-- `npm run gate` runs all of these. GitHub runs them too on this pull request, and they must be green. It doesn't run test:db. A /feature or /refactor run fills in its own body from .claude/skills/feature/pr-body.md. -->

- [ ] `npm run gate` (Claude: the test server's `run_checks`, preset `gate`; give the run ID)
- [ ] `npm run test:db` (if the database changed; Claude: preset `gate-db`), and `npm run test:db -- --shared` once if there's a migration (Claude: `db-shared`)
