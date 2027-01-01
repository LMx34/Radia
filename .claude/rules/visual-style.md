---
paths:
  - "src/**/*.tsx"
  - "src/app/globals.css"
  - "src/components/**"
  - "src/features/festive/**"
  - "docs/design/**"
---

# How Radia looks

"This file" below means `CLAUDE.md` and these rules together.

## Visual style

"Mauve dusk" (December 2026). The full spec is `docs/design/mauve-dusk-design.md`, and the stereo drawing is `docs/design/stereo-option-d.svg` (the bigger countdown, December 2026).

- **Colours** are tokens in `src/app/globals.css` (`bg`, `surface`, `line`, `text-muted`, `lilac`, `rose`…). Use the names, never raw hex, outside the stereo drawing.
  - Near-black plum backgrounds, with a "dusk sky" gradient (`bg-sky`) behind Home and profiles.
  - **Lilac means "do something":** primary buttons, play buttons, links, the active tab, the dial needle and the small caps labels.
  - **Rose means "people and urgency":** streaks, the friend-request dot, your own avatar, the countdown digits and the last seconds before the reveal.
  - **Jade (`#5FD3A0`) means "locked in":** the ring around friends and group members who've picked, and the number in Home's "X of your friends have locked in" line. Its one other job (Ben, 14 December 2026) is the "Requested ✓" or "Friends ✓" on a "People you might know" row after "Add friend".
  - Keep the jobs apart. Group colours are soft tones that sit with the palette.
- **Festive looks** (Ben, 25 December 2026), `src/features/festive/`, each only between its dates in `FESTIVE_SEASONS` (`src/config.ts`, Brisbane time). A script in the root layout marks `<html>` with `data-festive="<theme>"` just before the page becomes interactive, and the decorations use the `christmas:` and `new-year:` variants, so they're hidden otherwise.
  - **Christmas** (1 to 29 December): fairy lights round the stereo, Your pick, the reveal banner and every other Feed cover, snow drifts on them, snow falling behind Home and the Feed, and a red Santa filling a liked heart.
  - **New Year** (1 to 3 January): streamers with confetti on Your pick, the reveal banner and every other Feed cover (those covers also get gold tinsel; Home has none, as it didn't look good there), fireworks behind Home and the Feed, a party hat and a sign with the new year on the stereo, and a champagne-gold liked heart with a sparkle.
  - Decorations ignore taps, take no room (Home still fits without scrolling) and respect "reduce motion". Their colours (`bulb-*`, `snow`, `santa-*`, `champagne*`) are for decoration only.
- **Fonts:** Outfit for everything, Damion for the "Radia" name, Share Tech Mono for the countdown and codes, Barlow Condensed only for the printing on the stereo, Permanent Marker only for the words "Midweek Mix", and Bebas Neue only for the notifications setup headline.
- **Shared looks:** `PRIMARY_BUTTON` (one lilac pill per screen), `SECONDARY_BUTTON` and `CAPS_LABEL` in `src/components/buttons.ts`; cards (`src/components/card.tsx`) are rounded 18px on `surface` with a `line` border.
- Playful but uncluttered, with text contrast of at least 4.5:1 and touch targets of at least 44px.
- Animations respect "reduce motion".
- "Are you sure?" is always Radia's own slide-up sheet (`src/components/confirm-sheet.tsx`), never a browser pop-up.

## The design skill (`design-taste-frontend`)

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
  - its palettes, fonts, `system.css`, `system.js` or `starter.html` (use the Mauve dusk tokens, fonts and shared looks above);
  - stock photographs, shader effects or 3D scenes (Radia's pictures are album art and profile photos);
  - its 1440px "one section per screen" layouts (Radia is a phone app, about 390px wide);
  - its `page-type` and `site-kind` meta tags.
- **Keep Radia's rules:** existing copy stays unless someone asks to change it, new text is British English, every animation respects "reduce motion", and features and behaviour don't change in a visual task.
- **Its checker and finish gate** are for standalone pages. Don't start a build of the app with it (its `.taste-skill/` folder is ignored by Git). `npm run gate` and the `code-reviewer` stay the checks for app changes.
