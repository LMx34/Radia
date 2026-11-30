## What changed

<!-- In plain language: what's different for someone using Radia? -->

## How to try it

<!-- Steps on this pull request's Vercel preview (it uses the test database), or locally. -->

## Database

- [ ] No database change
- [ ] Includes a migration (applied to the test project only). It needs Lewis's approval, and the author doesn't merge it: Lewis's Claude Code applies it to the live database, then merges.

## Checks run

- [ ] `npm run lint`
- [ ] `npx next build`
- [ ] `npm run test:db` (if the database changed)
- [ ] `npm run test:browser`
