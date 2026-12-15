## What changed

<In plain language: what's different for someone using Radia (for a refactor: "Nothing should look or behave differently", then what was restructured and why).>

## How to try it

<Steps on this pull request's Vercel preview (it uses the test database), or locally.>

## Database

- [ ] No database change
- [ ] Includes a migration (applied to the test project only).

## Test-first run

This came through `/<feature|refactor>`: the tests were written from the approved spec, reviewed, and locked in `<lock commit short SHA>` before any code was written. CI's `tdd-lock` check confirms they haven't changed since.

<details>
<summary>Spec</summary>

<The approved spec.md, verbatim.>

</details>

### Test review: <APPROVE> (<n> rejection(s) before approval)

<The test-reviewer's verdict sentence, and any nits left.>

<!-- tdd-lock
<copied exactly from the test review>
-->

### Code review: <APPROVE> (<n> rejection(s) before approval)

<The code-reviewer's verdict sentence. Any findings left, each with why.>

### Gate

<The test server's report of the last `run_checks` with preset `gate` (or `gate-db`): its run ID, code line and one line per check.>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
