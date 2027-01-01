# Radia redesign: Mauve dusk

This is the agreed visual redesign of Radia (December 2026). It changes how the app looks, not what it does. Lewis approved it on a design canvas; this file is the written spec for building it. The canvas itself is at https://claude.ai/artifact/5cu2T9zG9qMymERgNJCjb6 (Lewis can open it; ask him for screenshots of any screen if something here is unclear).

`stereo-option-d.svg` (next to this file) is the reference drawing of the stereo. It's the original Mauve dusk stereo (`stereo-mauve-dusk.svg`) with a bigger countdown ("option D", 6 December 2026), in the same coordinates, so the two can be compared directly.

## Ground rules

- **Visual only.** Don't add, remove or change features, data, database rules or behaviour. Every screen keeps its current functionality and real data.
- **The mockups contain placeholders.** Names (Sam, Alex, Jordan, Riley), songs, counts ("9 friends", "12 picks", "3 comments") and album-cover gradients are stand-ins. Always show real data and real album art.
- **Skip the extras the mockups show that the app doesn't have**, unless Lewis asks for them:
  - a "Last week" button on the Feed;
  - streak counts or "Picked this week" next to friends on People;
  - the stats row (picks, streak, friends) on Profile, if the app doesn't already have it.
  Streaks already exist in the app, so show them wherever they already appear.
- **Keep the existing copy**, including "What’s your song of the week?" and "pick a songgg, any songgg". British English for anything new.
- **Keep every stereo animation and behaviour** that exists today (see "The stereo").
- Accessibility: text contrast at least 4.5:1, touch targets at least 44px, icon-only buttons get an `aria-label`, and all animation respects the phone's reduce-motion setting (fade instead).
- **This spec wins over the `design-taste-frontend` skill.** Use the skill's eye for polish, but never its palettes, fonts, photographs or effects (see "The design skill" in `.claude/rules/visual-style.md`).

## Fitting the current app

The mockups were drawn from an older description of the app, so some screens have moved on since. Where they differ, **keep the app's current layout and features, and apply the new style to them.** In particular:

- **Feed posts** stay compact, with likes, and comments in the slide-up sheet. Restyle them; don't switch to the mockups' large covers.
- **"Locked in"**: the rings on friends and group members, the group page's "7/12 locked in" bar and Home's "3 of your friends have locked in…" line all stay. They use their own colour, **jade** (`#5FD3A0`, see "Accents"), Lewis's choice on 6 December 2026: the ring around friends on People and members on group pages, and the number in Home's line (a little bolder and larger than the words around it). The group page's bar keeps the group's own colour.
- **Screens the mockups don't show** (Login and Sign-up, Group page, Settings, the first-run setup window, the confirm sheet, the comment sheet, the QR sheet, notifications and empty states) get the same treatment: the colours, fonts and components below.
- **Update the "Visual style" section of `.claude/rules/visual-style.md`** to describe this design.

## Colours

Put these in one place (CSS variables in the Tailwind 4 theme) and use the names, not raw hex, in components.

### Backgrounds and lines

| Token | Hex | Use |
|---|---|---|
| `bg` | `#121015` | Page background (all screens) |
| `bg-sky` | `linear-gradient(180deg, #221a24 0%, #161217 45%, #121015 100%)` | Home and Profile backgrounds (the "dusk sky") |
| `surface` | `#1c171e` | Cards, inputs, the picker's bottom sheet |
| `surface-raised` | `#241d27` | Selected rows (e.g. the chosen search result) |
| `nav` | `#151216` | Bottom navigation bar and the comment composer |
| `avatar` | `#28212c` | Avatar circles (letter initials) |
| `line` | `#2c2538` | Card borders |
| `line-strong` | `#3d3444` | Input borders, secondary-button borders, avatar rings |
| `divider` | `#29232d` | Dividers between posts and list rows; nav top border |
| `focus` | `#5a5066` | Focused input border |

### Text

| Token | Hex | Use |
|---|---|---|
| `text` | `#f5eff5` | Main text |
| `text-2` | `#d2c6d2` | Captions, secondary text |
| `text-muted` | `#aa9eac` | Artists, times, hints, placeholders |
| `icon-idle` | `#8f8292` | Inactive nav icons |
| `wordmark` | `#e4cdd6` | The "Radia" wordmark (dusty pink) |

### Accents: each has one job

- **Lilac means "do something"**: primary buttons, play buttons, links, the active nav tab, the dial needle, the small caps labels.
  - `lilac` `#d0c0ee`, text on lilac `#1f1530`, hover `#e0d5f4`
  - `lilac-tint` background `#2c2538` with text `#e0d5f4` (tags, the active tab, secondary chips)
- **Rose means "people and urgency"**: streaks, the friend-request dot, the user's own avatar, the countdown digits, the last 10 seconds before the reveal.
  - `rose` `#f08aa2`
  - `rose-tint` background `#3a2530` with text `#f5bccb`, border `#57374a`

- **Jade means "locked in"**: the ring around a friend or group member who's picked for the upcoming reveal, and the number in Home's "3 of your friends have locked in…" line. Its one exception (Ben, 14 December 2026): the "Requested ✓" or "Friends ✓" that replaces "Add friend" on a "People you might know" row.
  - `jade` `#5FD3A0`

- **The Midweek Mix CD** has its own colours, used only on it: a rainbow shimmer while the mix is open (`shimmer-pink` `#f0c3d3`, `shimmer-lilac` `#c4a6e6`, `shimmer-sky` `#9fd8e6`, `shimmer-butter` `#e8e0a6`), silver once it's closed (`silver-light` `#e6e3ea` to `silver-dark` `#9c97a3`), and its masking tape (`tape` `#e3d6bf`, with `tape-ink` `#2a1f2e`).

- **The Midweek Mix's own screens** (Lewis, 15 December 2026): the pop-out at `/mix` (the rack, the stories and answering) is darker and brighter than the rest of Radia, so it stands apart. These are used only there, never on Home or the Feed, which host the mix's CD and story bar among other things and keep the colours above.
  - `mix-bg` `#0d0a10`: the whole pop-out, which fills the screen.
  - `mix-card` `#1f1826`: the prompt card and your answer's card.
  - `mix-accent` `#f0a8bb`: the handwritten "Midweek Mix", the deadline on the prompt card, and "N comments" on a story.
  - `mix-label` `#b9a8d9`: the small caps labels there ("THIS WEEK'S PROMPT", "4 ANSWERS · 2 NEW", "YOUR ANSWER"), in place of lilac.
  - `mix-rule` (`rgb(196 166 230 / 0.35)`): the thin line under a story's caption.
  - **A deliberate exception:** "N comments" on a story is tappable (it scrolls down to the comments), so by the rule above it would be lilac. It's in `mix-accent` instead, Lewis's choice, to match the mix's other accents. It's the only tappable thing in `mix-accent`; the mix's buttons and links otherwise stay lilac.

Keep the roles separate, or they start competing. Group colours stay automatic, but choose them from soft tones that sit with this palette (the mockups use lilac tint and rose tint for two groups).

## Fonts

Load all through `next/font/google`.

| Use | Font | Details |
|---|---|---|
| The "Radia" wordmark | **Damion** | Header 34px; on the stereo about 50px, rotated −9°; reveal headline 56px |
| Everything else in the interface | **Outfit** 400 / 500 / 600 | See sizes below |
| Printing on the stereo (MON–SUN, COUNT, DOWN, RD-07) | Barlow Condensed 600 | Only inside the stereo drawing |
| Countdown digits | Share Tech Mono | Only on the stereo |
| Personal and group codes (e.g. K7MP-3QXR) | Share Tech Mono | So codes are easy to read out and type |
| The words "Midweek Mix" | Permanent Marker | Handwriting, about 11px on the CD's tape; never for anything else (prompts are in Outfit) |
| The notifications setup headline ("Radia works better with notifications on") | Bebas Neue | 48px, line height 0.95, letter-spacing 0.02em, capitals, "ON" in lilac; never for anything else. Loaded by `src/features/first-run/notifications-step.tsx`, not the root layout, so only Home preloads it |

Outfit sizes: page titles 24px/600 (letter-spacing −0.3px); Home heading 22px/600; song titles 16–17px/500–600; body 14–15px; meta 13px; small caps labels 11px/600, uppercase, letter-spacing 1px, in lilac (e.g. "YOUR PICK · LOCKS SUNDAY", "SEARCH SPOTIFY", "3 COMMENTS", "PAST PICKS").

## Shared components

- **Bottom nav** (music note → Feed, house → Home, planet → People): 84px tall including the bottom safe area, background `nav`, top border `divider`. Icons 24px outline, stroke 1.8, colour `icon-idle`. The active tab is a 56×44 pill, radius 14, `lilac-tint` background, `line-strong` border, icon `#e0d5f4`. The friend-request dot is rose, 8px, with a 2px ring in the nav colour.
- **Header**: on Home, one row on one centre line: the Midweek Mix CD (80px) on the left, the Damion "Radia" wordmark in the middle and a 48px avatar on the right. Other pages: the wordmark on the left and a 36px avatar top right. The avatar opens the profile.
- **Primary button**: pill, lilac background, `#1f1530` text, weight 600, height 44–54px. One per screen.
- **Secondary button**: pill, transparent, `line-strong` border, `text` colour.
- **"Leave feedback"** on Home and the Feed (Ben, 31 December 2026): a small pill, only as wide as its words, with a thin dusky red border (`feedback-line` `#a34856`), used for nothing else, and `text-muted` words. It should be noticeable but quiet. On the Feed it sits at the right of "This week’s picks", smaller (32px tall and 12px text, with a 44px tap area). In Settings it's a normal secondary button.
- **Cards**: radius 18, `surface` background, `line` border, padding 14.
- **Tags**: 11px, padding 2px 8px, fully rounded.
- **Inputs**: 46–48px tall, radius 14, `surface` background, `line-strong` border (`focus` when focused).
- **Avatars**: circles, `avatar` background, `line-strong` ring, letter initial in `text`; the user's own avatar uses rose tint.
- **Play button**: lilac circle (44px in lists and cards, 52px on large covers) with a dark triangle; a "0:30 PREVIEW" pill sits bottom-left on large covers.
- **Album covers**: real artwork, radius 16 on the Feed, 8–12 elsewhere.

## The stereo

Replace the current stereo illustration with the new one in `stereo-mauve-dusk.svg`: front-on, a black-plum body with rose-gold metal trim, a rose-gold handle and rivets, two knurled knobs with lilac pointers, a dial window showing MON–SUN (SUN in rose), four rose-gold keys, the oval speaker grille with a smoked-glass display, rose countdown digits with faint "88:88:88" ghost segments behind them, and "Radia" in Damion on the right.

**Option D** (`stereo-option-d.svg`, 6 December 2026) made the countdown readable on a phone. The oval is bigger (centre 252,258 in the panel's units; 142 by 98 from the centre, so 284 by 196 across, with the glass 118 by 76 from the centre, so 236 by 152 across), and the crescent and on-air light moved left to make room. The countdown is two lines inside the glass: the days on their own small line, then hours:minutes:seconds in digits about 58 units tall (about 29px on a phone). COUNT and DOWN are slightly smaller (9 units), and "Radia" is about 50 units, with RD-07 below it.

Turn the SVG into a component and wire up the dynamic parts:

- **Countdown**: the days left on their own line ("3 DAYS", "1 DAY", "TODAY" on reveal day, or "TOMORROW" on the afternoon and evening before, when it's under a day away but not yet the day), then live hours:minutes:seconds to the next reveal (drawn as `3 DAYS` and `04:17:52`).
- **Dial needle**: the two vertical lines in the dial window. Their x position is `138 + fraction × 344` in the panel's coordinates, where `fraction` is how far through the week we are (0 just after a reveal, 1 at the reveal).
- **On-air light**: the small circle left of the oval. Lilac with a soft halo when the user has picked; dark (`#2a2630`) when not.
- **Keep everything the current stereo does**: the needle moving across the week, the dial pointers ticking, the on-air light, the shake in the last 10 seconds, the celebration at zero, and tapping the centre oval to open the song picker.
- On Home it's drawn at about 320px wide, centred, with a soft lilac glow behind it (`radial-gradient(ellipse, rgba(208,192,238,0.16) 0%, transparent 70%)`).

## Screens

### Home
`bg-sky` background with the lilac glow behind the stereo. Header: wordmark, streak chip (rose tint with a rose dot, e.g. "4 week streak"), avatar. Then the stereo, and "What’s your song of the week?". (December 2026: the header became the Midweek Mix CD, "Radia" and the avatar, and "pick a songgg, any songgg" was removed.) Below: the "your pick" card (cover 64px, "YOUR PICK · LOCKS SUNDAY" label, song, artist, lilac play button), then a secondary "Change pick" button. The post-reveal banner keeps working, in this style.

### Song picker
Back arrow and "Pick your song". A "SEARCH SPOTIFY" label above the search field. Results are rows (48px cover, song, "Artist · Album"); the chosen row gets `surface-raised` with a `line-strong` border and a lilac tick. The confirm step is a bottom sheet (`surface`, top corners radius 24, a small drag handle): the chosen song, "Caption (optional)" with a textarea and a 0 / 150 counter, and a full-width lilac "Save pick" button.

### Feed
Label "REVEALED SUN 30 NOV · 1:00 PM" (real date), title "This week’s picks", a "Replay the reveal" chip in lilac tint. Posts: avatar, name, group tags, large cover with "0:30 PREVIEW" pill and play button, song, artist, caption, "Open in Spotify" secondary pill, and a comment link with a speech-bubble icon. Posts are separated by a `divider` line.

### Post and comments
Back arrow and "Sam’s pick" (real name). A card with the cover (96px), song, artist, tags, play button and caption. "3 COMMENTS" label, then comments (32px avatar, bold name, muted time, text). Composer pinned at the bottom: rounded input "Add a comment" and a lilac round send button.

### People
Title "People". Friend requests as rose-bordered cards with "Accept" (lilac) and "Decline" (secondary). Name search field. "Your code" card (subtle gradient from `#28212c` to `surface`) with the code in Share Tech Mono, "Share link" and the QR code on a light tile. "FRIENDS" and "GROUPS" sections with small lilac links on the right ("Add with code", "New group"); rows 52px with dividers; groups show a rounded square with their colour dot and the member count.

### Profile
`bg-sky` background, "← Back" and a settings icon. Large avatar (84px, lilac ring), name, "On Radia since …". "PAST PICKS" label, then a 3-column grid of covers with a small date pill bottom-left of each.

### The reveal (three moments)
1. **Last 10 seconds** (on Home): the background warms to rose (`linear-gradient(180deg, #2a1a24 0%, #171217 45%, #121015 100%)`) with a rose glow behind the stereo; the stereo shakes; the streak chip becomes "Reveal in 7"; the pick card reads "LOCKED IN" with a rose border and a lock icon; heading "Here it comes…".
2. **Zero, "The picks are in!"**: a lilac flash bursts from behind the stereo (`radial-gradient(circle at 50% 27%, #d0c0ee 0%, #8a76a8 17%, #3a2d44 40%, #121015 70%)`), confetti in lilac, rose, dusty pink and white, digits at 00:00:00, "The picks are in!" in Damion 56px, "N friends picked a song this week" (real count), a row of overlapping avatars, a full-width lilac "See this week’s picks" button and a quiet "Later" link.
3. **Unveiling the Feed**: a sticky header with "REVEALING · 2 OF 6" and a 6-segment lilac progress bar, plus a "Show all" button. Revealed posts look normal; the next one is sealed: a striped card (`repeating-linear-gradient(135deg, #1c171e 0 14px, #211a23 14px 28px)`) with a soft lilac shimmer, a vinyl icon, "Alex’s pick" and "Keep scrolling to reveal". Each card opens as it scrolls into view, with a burst after the last one (as the app does today).

With reduce-motion on: no shake, flash or confetti animation; use simple fades.

## Rolling it out

Follow "Working together" in `CLAUDE.md`. This touches every screen, so split it into small pull requests, each on its own `lewis/…` branch from the latest `main`, in this order:

1. **Foundations, Home and the stereo:** colour tokens, fonts, shared components (nav, buttons, cards, inputs, avatars, tags), the new stereo and Home.
2. **Picking and the Feed:** song picker, Feed, post page, comment sheet.
3. **People and the rest:** People, group page, profile, settings, login and sign-up, first-run setup, the other sheets.
4. **The reveal:** the three moments above.

Each one: run the checks and the `code-reviewer` agent, open the pull request with a plain-language summary and what Lewis should look at in the preview, and wait for Lewis to check and merge it before starting the next.
