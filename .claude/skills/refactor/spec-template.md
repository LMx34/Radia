# Refactor spec: <what's being restructured>

## Goal
<What will be restructured and why (in the user's words). Two or three sentences.>

## Behaviour that must not change
<Numbered, observable and testable: the inputs, outputs and side effects that the locked tests will pin down. Include the edge cases and the privacy behaviour.>
1. …

## Target structure
<Where the code ends up: modules, files and exported functions after the refactor. Not a step-by-step plan.>

## Testable interface
<What the tests call. It should stay the same through the refactor; if it can't, say how the tests reach the behaviour instead.>

## Test layers
- Unit (Vitest): …
- Database rules: … or "none"

## Out of scope
- …

## Open questions
<Must be empty before approval.>
