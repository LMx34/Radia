---
name: refactor
description: Radia's test-first pipeline for restructuring code without changing behaviour (spec → tests of current behaviour → lock → refactor → gate → review → pull request). Run it only when the user typed /refactor, or said yes when you suggested it for a risky refactor. Never start it unprompted.
argument-hint: <what to restructure, and why>
---

# /refactor: $ARGUMENTS

This is the `/feature` pipeline (`.claude/skills/feature/SKILL.md`) with the differences below. Read that file and `.claude/rules/test-first.md` now, then follow the feature steps 0 to 8, swapping in these:

## Differences from /feature

- **Branch:** `<name>/refactor-<slug>`, and run `state start refactor <slug>`.
- **Spec:** write it from `.claude/skills/refactor/spec-template.md`:
  - the behaviour that must not change (the requirements);
  - the target structure;
  - out of scope.
  
  The user approves it as in `/feature`.
- **Tests:** launch `test-writer` with `mode: refactor`. It writes tests of the **current** behaviour and **no stubs**. The red check is `red_check` with `expect: "pass"` (the test server, see `.claude/rules/test-server.md`): they must all pass **before** anything is restructured. The `test-reviewer` also gets `mode: refactor`.
- **Lock:** there are no stubs, so there's just the `test(lock): <slug>` commit and `state lock`.
- **Refactor:** restructure the code. The locked tests must keep passing unchanged, checked with `run_checks` preset `fast` as you go and preset `gate` at the end. If they can't pass, the refactor changed behaviour. Rethink it, or stop and ask.
- **Code review:** the task description is the spec, plus: "This is a refactor: confirm that behaviour hasn't changed."
- **Pull request:** "What changed" says nothing should look or behave differently, then what was restructured and why.
