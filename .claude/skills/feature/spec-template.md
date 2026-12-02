# Spec: <feature name>

## Goal
<What the user asked for, in their words, and why it matters to someone using Radia. Two or three sentences.>

## Acceptance criteria
<Numbered, each one observable and testable. "When …, then …" works well.>
1. …

## Edge cases
<Empty states, limits (character caps, result caps, minimum lengths), duplicates, a reveal boundary (Sunday 13:00 Brisbane), a week with no pick, failures (network, save), invalid input.>
- …

## Privacy and permissions
<Who may see or do what: a stranger, a friend, a group-mate, the owner, a logged-out visitor. Anything touching picks, profiles, comments or likes follows the visibility rule, enforced in the database. Write "None" if nothing here touches other people's data.>
- …

## Testable interface
<Only what the tests need to call. Module paths, exported functions with their signatures and return shapes, server actions, database functions and their arguments. Not how they work.>
- `src/features/<area>/<file>.ts`: `export function …(…): …`

## Test layers
- Unit (Vitest, `scripts/tests/unit/<area>/`): …
- Database rules (`scripts/tests/database/rules.mjs`): … or "none"
- Logic scripts: … or "none"

## Out of scope
- …

## Open questions
<Anything still undecided. Must be empty before approval.>
