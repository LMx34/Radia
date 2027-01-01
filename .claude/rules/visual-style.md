---
paths:
  - "src/**/*.tsx"
  - "src/app/globals.css"
  - "src/components/**"
  - "src/features/festive/**"
  - "src/features/people/groups.ts"
  - "src/config.ts"
  - "docs/design/**"
---

# How Radia looks

The design skill's rules are in `.claude/rules/design-skill.md`.

## Visual style

"Mauve dusk" (December 2026). The full spec is `docs/design/mauve-dusk-design.md`, and the stereo drawing is `docs/design/stereo-option-d.svg` (the bigger countdown, December 2026).

- **Colours** are tokens in `src/app/globals.css` (`bg`, `surface`, `line`, `text-muted`, `lilac`, `rose`…). Use the names, never raw hex, outside the stereo drawing.
  - Near-black plum backgrounds, with a "dusk sky" gradient (`bg-sky`) behind Home and profiles.
  - **Lilac means "do something":** primary buttons, play buttons, links, the active tab, the dial needle and the small caps labels.
  - **Rose means "people and urgency":** streaks, the friend-request dot, your own avatar, the countdown digits and the last seconds before the reveal.
  - **Jade (`#5FD3A0`) means "locked in":** the ring around friends and group members who've picked, and the number in Home's "X of your friends have locked in" line. Its one other job (Ben, 14 December 2026) is the "Requested ✓" or "Friends ✓" on a "People you might know" row after "Add friend".
  - **Gold (`gold`, `gold-light`, `gold-deep`) means "golden record":** the border round the post you chose, the record icon and its number, the badge on a profile's covers and the introduction. New Year's `champagne` is a separate gold, for decoration only.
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
