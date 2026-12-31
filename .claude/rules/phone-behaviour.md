---
paths:
  - "src/features/navigation/**"
  - "src/lib/supabase/proxy.ts"
  - "src/proxy.ts"
  - "src/lib/keyboard.ts"
  - "src/components/confirm-sheet.tsx"
  - "src/components/bottom-sheet.tsx"
  - "src/app/globals.css"
---

# Making it feel like an app on a phone

## Your place on the Feed

Within Radia, going from the Feed to a post, its comments, a profile or Home, then back, returns you to the same post.

- **Which post, not how far down.** It notes the post at the top of the screen and how far its top was from the top of the screen, because album covers load at different speeds and move the page about.
  - The note is in sessionStorage (`radia:feed-place`), so it lasts while Radia is open and is gone once it's been fully closed.
  - It's noted as you scroll and the moment you tap or press a key, never as the Feed is hidden: by then the next page can be on screen above it, moving its posts down (iPhones don't correct for that).
  - The code is in `src/features/navigation/feed-place.ts` (the rules) and `feed-place-keeper.tsx` (on the Feed).
- **Coming back** puts that post back where it was, once it has appeared (it waits up to 8 seconds), and holds it there for 2.5 seconds while the page settles, unless you scroll or tap first. A deleted post is skipped and you stay where you are.
- **It starts at the top:**
  - after a new reveal (the note is for an older one);
  - when you arrive from the reveal notification or Home's banner (`/feed?reveal=1`), but not when you come Back to that address;
  - when you tap a link to the Feed (the bottom bar) with no place noted, such as on a fresh visit (`arrivedByLink` in `coming-back.ts`). Next.js only scrolls a page to the top when its content starts above the screen, so a page scrolled a little would otherwise leave the "Radia" header partly hidden;
  - after Radia has been fully closed.
- **Back or a link.** `src/features/navigation/coming-back.ts` tells them apart: the browser's `popstate` (or a page loaded by Back) counts as Back for 10 seconds, and tapping any link clears it.
- **Hidden pages.** Next keeps recent pages in the background, hidden, so the Feed's setup runs each time it's shown again. Leaving the Feed stops a playing preview (`src/features/pick/preview-button.tsx`).
- **The reveal never replays** on coming back (see "The reveal" in `.claude/rules/feed-and-posts.md`).
- **Separately,** the 30-minute "pick up where you left off" below covers iOS closing the Home Screen app in the background.
- **Testing.** `npm run test:feed-position` checks most of this in a headless browser at phone size, with scroll anchoring off as on an iPhone (see `.claude/rules/testing.md`). Chrome puts the scroll back by itself on Back, so telling Back from a link is checked by the unit tests (`scripts/tests/unit/navigation/coming-back.test.ts`).

## Picking up where you left off

This happens in the Home Screen app only. A browser tab keeps its own place.

- **The problem.** iOS can close or reset Radia in the background (while you're in Spotify, say), and then reopens it on Home.
  - There's an open WebKit bug ([259492](https://bugs.webkit.org/show_bug.cgi?id=259492)) where it resets after an external link that redirects.
  - Radia can't stop this, so it puts you back instead.
- **What Radia notes:**
  - the page, in the `radia-resume` cookie, which lasts 30 minutes from when you leave;
  - the post at the top of the screen, in localStorage (`radia:resume`).
  - The code is in `src/features/navigation/resume.ts` and `src/features/navigation/resume-tracker.tsx`.
- **Coming back.** If the app opens on Home while the cookie is there, the server sends it straight back to that page (`src/lib/supabase/proxy.ts`), and the page scrolls back to the same post.
- **Clearing it.** Moving to Home within Radia clears the note.
- **No replays.** The note is only the page, so the reveal never replays.
- **Testing.** This can only be tried for real on the live site.

## The keyboard doesn't hide things

`src/lib/keyboard.ts`. Nothing changes on computers.

- **The slide-up sheet** sits just above the keyboard.
- **A form's button** (such as "Save pick" under the caption) stays in view while you type, without pushing the box off the top.
- **Search boxes** (Find friends, the song picker) move to the top while you type, so the results have room.
- **The Midweek Mix's search** (Lewis, 15 December 2026) can't scroll up, as the prompt is pinned, so on a phone things step aside instead (`src/features/mix/search-room.ts`):
  - from tapping the box, the prompt, and the caption and Submit all step aside, and the status line ("Searching…") is only read out while results show;
  - nothing comes back until the search is settled: a song chosen, or the keyboard gone with one still chosen (after a moment). The keyboard going isn't enough, as tapping a result takes the keyboard away before the tap lands: anything moving then makes it miss the song. Choosing a song puts the keyboard away;
  - then everything comes back, and the chosen song is kept in view as the part it scrolls in changes size;
  - **"Add caption" and "Edit caption"** sit under the rack, so the box is scrolled into view with its buttons as the pop-out shrinks above the keyboard (`scrollToShow`, Lewis, 31 December 2026). With too little room for both, the box wins;
  - never hide things on the pop-out's `data-keyboard` mark: it means the visible part of the screen shrank, which pinch-zooming also does.

## Gestures and dialogs

- **Zooming.** A double tap doesn't zoom the page, but pinching still does.
  - **Pinching out springs back** on every page (Ben, 16 December 2026): the viewport has `minimum-scale=1` (`layout.tsx`), and `html` and `body` are `overflow-x: clip` (`globals.css`), as an iPhone lets you zoom out, and stay zoomed out, on a page wider than the screen. Zooming in still works.
    - **A sideways-scrolling row must be `relative`** (Ben, 20 December 2026). Its scroll box clips only what it contains, and an absolutely positioned child (`sr-only` text included) belongs to the nearest positioned ancestor. Without `relative`, the Midweek Mix row's `sr-only` words made the Feed about 1,100px wide on a phone.
  - **No zoom when typing.** iPhones zoom in on any text box under 16px. On touch screens every text box is at least 16px (`globals.css`), and on iPhones and iPads only, `maximum-scale=1` is added to the viewport (`src/lib/no-focus-zoom.ts`). iOS ignores it for pinching, so pinch-zoom still works; Android never gets it, as there it would block pinching.
  - A zoomed-in page shrinks the visible part of the screen, which pushed the comments sheet's title under the status bar and left a gap above the keyboard (December 2026).
- **The sheet and the keyboard.** While the keyboard slides in or out, the slide-up sheet refits every frame (`src/components/sliding-dialog.ts`), so it stays right on top of it, and its top never goes under the status bar (`bottom-sheet.tsx`).
  - With the keyboard up, the sheet's colour carries on behind it (an iPhone's keyboard is see-through), and the dimming always covers the whole screen, not just the part the sheet fits.
- **The sheet's `<dialog>` is clipped, never scrollable** (`overflow: clip`, also on the Midweek Mix pop-out). Opening it focuses something in the panel while it's still below the screen, and an iPhone then scrolled the dialog to show it: the sheet flew up the screen with the page undimmed below it, then snapped into place (December 2026).
- **People's code boxes.** "Add a friend" and "Join a group" share one box (`CodeForm` in `src/features/people/forms.tsx`): switching keeps the keyboard up and the page still, and the box is cleared and relabelled. Codes type in capitals, with autocorrect off. Opening a form puts the cursor in its box without scrolling (`focus({ preventScroll: true })`, never `autoFocus`).
- **The bottom bar.** Tapping the icon of the page you're already on scrolls it back to the top, as in Instagram.
- **"Are you sure?"** is always Radia's own slide-up sheet (`src/components/confirm-sheet.tsx`), never the browser's pop-up.
  - It's used for Remove friend, Leave group, Remove member, New code, cancelling a friend request and Delete comment.
  - It shows the question, what it means, a button to go ahead and one to back out.
- **Codes.** Your code, and a group's invite code, open in the slide-up sheet from a compact row.
- **Pull to refresh** (`src/components/pull-to-refresh.tsx`) is on the Feed, People, profiles, group pages and Home.
  - Pulling down from the very top fetches the page's data again without reloading the app.
  - A small stereo dial drops in, turns as you pull, and spins while it refreshes.
  - It never starts partway down the page, or while a slide-up sheet or the first-run setup is open.
  - The Midweek Mix pop-out has none: pulling down from the top of its content closes it, like an Instagram story (Lewis, 15 December 2026; `pullFrom` in `src/components/sliding-dialog.ts`).
  - The dial's own box stays at the top of the screen, and only the dial inside it moves out of sight. It comes first on its pages, and Next.js scrolls a page into view as you arrive if any of its top-level elements starts above the screen: a box tucked above it once hid the "Radia" header and the Midweek Mix bar on the Feed (December 2026). `unit/navigation/pull-to-refresh.test.ts` and `test:feed-position` (S2c) check this.
