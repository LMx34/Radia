---
paths:
  - "src/app/globals.css"
  - "docs/design/**"
  - "skills-lock.json"
---

# The design skill (`design-taste-frontend`)

"This file" below means `CLAUDE.md` and `.claude/rules/visual-style.md`.

A third-party skill (tasteskill, from the `Leonxlnx/taste-skill` GitHub repo) that each person installs on their own computer. It isn't in the repo. Only `skills-lock.json` is committed, and it pins the version everyone installs. The `skills` tool keeps the real copy in `.agents/skills/design-taste-frontend/` and links (or copies) it into `.claude/skills/design-taste-frontend/`, and Git ignores both.

- **If it isn't installed** (there's no `.claude/skills/design-taste-frontend/SKILL.md`) and a task touches how Radia looks, tell the person and offer to install it before starting. Install it only once they say yes:
  - run `npx skills@1.10.1 install --agent claude-code --frozen-lockfile` in the project folder. It installs the version pinned in `skills-lock.json`, for this project only, and fails rather than change the lock. (The tool's own version is pinned too, as older ones read the lock differently.)
  - Don't use `npx skills add`. It fetches the latest version and rewrites `skills-lock.json`, so people end up on different versions. Updating the pinned version is its own small pull request (`npx skills update`).
  - It needs Node 22+ and Chrome or Edge, which `SETUP.md` already covers. Restart Claude Code afterwards so the skill loads.
- **Never commit the skill's folders** (`.agents/` or `.claude/skills/design-taste-frontend/`), even if Git shows them. They're 39 MB of someone else's code with no licence file, and the repo is public. If `skills-lock.json` changes in a branch that isn't about the skill, leave the change out.

The skill is for taste: spotting screens that look generic or "AI-made", plainer copy, and quiet micro-interactions. It was written for marketing websites, so in Radia it ranks below this file and `docs/design/mauve-dusk-design.md`. Where they disagree, Radia wins.

- **Use it** to review, polish or restyle a screen, or to build a page that really is a website (a landing page for Radia, say).
- **Take from it:** its eye for generic layouts and copy, hover and press states (a 2px lift, a button that presses), and one entrance animation where a screen deserves it.
- **Never take from it** into the app:
  - its palettes, fonts, `system.css`, `system.js` or `starter.html` (use the Mauve dusk tokens, fonts and shared looks in `.claude/rules/visual-style.md`);
  - stock photographs, shader effects or 3D scenes (Radia's pictures are album art and profile photos);
  - its 1440px "one section per screen" layouts (Radia is a phone app, about 390px wide);
  - its `page-type` and `site-kind` meta tags.
- **Keep Radia's rules:** existing copy stays unless someone asks to change it, new text is British English, every animation respects "reduce motion", and features and behaviour don't change in a visual task.
- **Its checker and finish gate** are for standalone pages. Don't start a build of the app with it (its `.taste-skill/` folder is ignored by Git). `npm run gate` and the `code-reviewer` stay the checks for app changes.
