# Your personal Claude Code notes (example)

**To use it:** copy this file to `CLAUDE.local.md` in the same folder, then edit it. Git ignores `CLAUDE.local.md`, so it's never committed. Claude Code reads it alongside `CLAUDE.md`.

**Keep it about you:** your experience, how you like to work and your role. Rules that apply to everyone belong in `CLAUDE.md` or `.claude/rules/`.

**Collaborators:** fill in the template below and delete the whole "Lewis only" section. You never use live keys or `--live` commands. **Lewis:** delete the template and keep your section.

---

## About me

- **Who:** <your name>. My branches start with `<your-name>/`.
- **Experience:** <for example: new to coding / comfortable with JavaScript / professional developer>.
- **Computer:** <Windows or Mac>, <editor>.

## How I like to work

- <how much explanation you want, for example "explain each step briefly" or "skip the explanations">
- <anything else, for example "show me the app after each visible change">

---

## Lewis only: owner notes (collaborators, delete this section)

### About me

- **Who:** Lewis, Radia's owner. My branches start with `lewis/`.
- **Experience:** minimal coding experience. You (Claude Code) are leading the build.
- **Computer:** Windows, VS Code.

### How I like to work

- Explain what you're doing in plain language, briefly. Avoid jargon, or explain it in one line when it's unavoidable.
- Work in small steps. After each step that changes something visible, start the app and tell me exactly what to open and what I should see.
- When I need to do something myself (signing up for a service, copying a key), give me numbered click-by-click steps.
- Commit to Git after each working step, with a clear message.

### My role as owner

- I'm the only one who merges pull requests into `main`. Merging deploys the live site.
- I use the live keys (`.env.local`) and the `--live` commands. Collaborators never do.
- **Before merging a pull request with a migration:** make sure the checks pass on the test project first, and only then apply the migration to the live database, just before merging.
- **After merging:**
  1. run `npm run test:browser -- --live`;
  2. confirm the live data is unchanged (print counts only);
  3. update "Current status" in `CLAUDE.md`.
