# Master spec: Midweek Mix

The plan for the whole feature, split into five `/feature` runs on one branch (`lewis/feat-midweek-mix`) and one pull request at the end, like the admin centre. Each run has its own detailed spec in `.claude/tdd/<run>/spec.md` (git-ignored), written from this file. Read this whole file, then work only on the run you were asked to do.

Agreed with Lewis on 10 December 2026. Visual mock-ups (you may not be able to open them): https://claude.ai/artifact/Ctyyc2LXXdx6353zXmJd7w

## What it is

Every week there is one prompt for everyone on Radia, such as "A song for driving home at 2am". People answer it with one song and an optional caption. It is a shared, group activity, separate from song of the week, which stays the main feature. The mix must never pull attention away from song of the week.

- **See before you answer** (Lewis, 31 December 2026, in place of "answer to see"). As soon as the mix opens you can see, play, like and comment on your people's answers, whether or not you've submitted your own, so their songs can inspire yours.
- **Visibility.** The usual Radia rule applies everywhere: you only see answers of people you are connected to (friends, or members of a group you share). On an answer you can see, you see every like and comment, whoever made them (Lewis, 2 January 2027). Enforce this in the database with row-level security, like picks.
- Use British English in all text users see.

## Timing (Australia/Brisbane, UTC+10, no daylight saving)

- A new prompt opens every **Tuesday at 00:00** and answers close on **Friday at 23:59:59** (Lewis, 30 December 2026; Thursday before the prompt for 29 December).
- After it closes, anyone connected can view the answers, and comments stay open, until the next prompt opens. Nobody can submit an answer after it closes.
- The "current mix" is the latest prompt whose opening time has passed. It stays current until the next one opens.
- If no prompt has opened yet, the mix shows a friendly empty state ("The first Midweek Mix drops on Tuesday") and the Feed story bar is hidden.
- Prompts that haven't opened yet must be unreadable by users (so nobody can peek at future prompts).

## Data (store everything, delete nothing)

Past mixes will later be shown in a "CD wallet" archive grouped by prompt, so every week's prompt, answers and comments must be kept and linked to their prompt. Don't add the archive now.

Suggested tables (adjust names to the project's conventions, and explain any change):

- **`mix_prompts`**: `id`, `opens_on` (a date, which must be a Tuesday; unique), `prompt` (text), `created_at`.
  - `opens_at` and `closes_at` are worked out from `opens_on` in Brisbane time (Tuesday 00:00 to Friday 23:59:59), e.g. as generated columns or in a view or function.
  - (Since 1 January 2027, admins plan prompts on the admin centre's Midweek Mix page, as drafts until they're confirmed. See `.claude/rules/database.md`.)
  - Lewis adds prompts himself in Supabase's Table Editor, so he should only have to type a date and the prompt. Check that the date is a Tuesday.
- **`mix_answers`**: `id`, `prompt_id`, `user_id`, the same song fields as `picks` (including any added since, such as an explicit flag), `caption` (optional, up to 150 characters), `created_at`, `updated_at`.
  - One answer per user per prompt.
  - Inserts are allowed only while that prompt is open.
  - **The song can never be changed after submitting.** Enforce this in the database (e.g. a trigger). The caption can be edited by its owner at any time.
  - Users can't delete answers.
- **`mix_comments`**: `id`, `answer_id`, `user_id`, `body` (up to 500 characters), `created_at`. Same visibility rules as comments on picks. Allowed at any time, including after the mix closes.
- **`mix_views`**: `user_id`, `answer_id`, `viewed_at`, one row per pair. Each user can only read and write their own rows. This drives the "new" (rainbow) versus "viewed" (silver) states.

Who can read an answer:

- the person who wrote it, always;
- a connected person, once the prompt has opened, whether or not they've answered it.

Answers to a prompt that hasn't opened stay hidden. (The `mix_answerers` function, which said only who had answered, is no longer used by the site.)

Matching answers (the same Spotify track from more than one person) are grouped in the interface by `spotify_track_id`. No extra table is needed.

## Look and feel

Use the app's existing mauve dusk colours, Outfit for the interface and Damion for the "Radia" wordmark. New pieces:

- **Handwriting:** "Permanent Marker" (Google Fonts) for the "Midweek Mix" label only. Prompts are always written in Outfit.
- **CD shimmer (new or open):** a conic gradient through roughly `#f0c3d3`, `#c4a6e6`, `#9fd8e6`, `#e8e0a6`. Lewis is happy with these colours.
- **CD silver (viewed or closed):** the same shape in greys, roughly `#e6e3ea` to `#9c97a3`.
- **Masking tape:** roughly `#e3d6bf`, with dark marker text.
- **The pop-out's own colours** (Lewis, 15 December 2026), darker and brighter than the rest of Radia so the mix stands apart: `mix-bg` `#0d0a10` behind everything, `mix-card` `#1f1826` for the prompt card and your answer's card, `mix-accent` `#f0a8bb` for "Midweek Mix", the deadline and "N comments", `mix-label` `#b9a8d9` for the small caps labels, and `mix-rule` for the thin line under a story's caption. Only in the pop-out: Home's CD and the Feed's story bar keep Radia's usual colours. Details, and why "N comments" isn't lilac, are in `docs/design/mauve-dusk-design.md`.
- Respect the phone's "reduce motion" setting for every animation.

## Home

- **Header**, in one row with everything on the same centre line:
  - **left:** the Midweek Mix CD (80px);
  - **centre:** "Radia" in Damion. Tapping it scrolls Home to the top if it's scrolled, otherwise refreshes it;
  - **right:** the profile photo, enlarged to 48px. It still opens the profile.
- **The CD should look like a real CD:**
  - a thin bright rim and faint concentric rings;
  - a soft diagonal shine;
  - a silver band round the centre, then a see-through plastic ring, then a small centre hole showing the background.
- **The tape:**
  - a strip of masking tape with "Midweek Mix" handwritten on it (about 11px);
  - slightly angled (about -7 degrees), with rough, torn-looking ends, and hanging a little past the disc's edges;
  - **its top edge runs across the middle of the centre hole, so the top half of the hole shows.**
- **Tuesday to Friday (open):** the rainbow shimmer, plus a soft glow that pulses slowly (about 3 seconds), the whole time it's open, even after you've answered.
- **Saturday to Monday (closed):** plain silver, no glow, just a slight shadow.
- In both states, tapping the CD opens the mix pop-out.
- No number badges on the CD.
- Remove the line "pick a songgg, any songgg". Keep "What's your song of the week?".
- Move the stereo down a little to fit the taller header. Keep "Radia" written on the stereo too.
- Home shouldn't need to scroll yet. Later the CD wallet will sit further down.

## The pop-out

- The mix opens as a pop-out that fills the whole screen, with no rounded edges and nothing of the page behind showing, so it looks like a page of its own (Lewis, 15 December 2026, as the framed sheet felt cramped). It's still a pop-out over the page it was opened from, which stays where it was underneath (so the Feed doesn't move, and the stories' sound still starts on an iPhone). On a computer, its contents sit in the middle, as narrow as the rest of Radia.
- **Going back is one layer at a time:** Home > rack > stories. The back arrow at the top left (and Esc, and Android's back button) goes from the stories or the song search to the rack, and from the rack to Home. Swiping down closes the whole pop-out at once, straight to Home, sliding it away over the dimmed page.
- **Swiping down closes it, like an Instagram story** (Lewis, 15 December 2026):
  - from the parts that never scroll (the top bar, and the pinned prompt card in the rack and answering) wherever the finger starts on them;
  - anywhere else only when that part is already scrolled to its very top as your finger goes down, and the first movement is downward. So scrolling back up through a story's comments never closes anything, and neither does a sideways swipe;
  - never from the comment box or the search box, while the keyboard is up, on a story whose comment box has words in it, once you've searched, chosen a song or written a caption (on the rack too, as it's kept for when you come back), or while your caption is being edited, so nothing you've typed or chosen is thrown away (the top bar still closes it);
  - a short pull springs back.
  - The pop-out has no pull to refresh, as that gesture now closes it. Other people's new answers and comments show the next time you open it.
- Give it its own address, so the phone's back gesture closes it and links work.
- The title is "Midweek Mix" in handwriting.
- **This week's prompt is pinned at the top** of every view in the pop-out except the stories, on a card with a small strip of masking tape on its top edge. The stories start with the same card (Lewis, 15 December 2026, in place of a strip of tape that cut long prompts off), smaller and without the tape or the deadline, scrolling with the story. The prompt is always shown in full.
- **The deadline on the card** is spelt out so nobody misses it (Lewis, 15 December 2026): "Submissions close Friday night 11:59pm", in the mix's accent and semibold with a small clock, while it's open ("night" only from 6pm, for test prompts with other times). Once it closes, a quiet grey "Closed". It's the only place the deadline is shown.
- Comments are part of the stories, under each answer on the same screen. Never open a second pop-out or a separate comments screen.

### Open, and you haven't answered

- **The rack**, with a blank CD in the first slot, where yours will sit (Lewis, 31 December 2026): a dashed outline, a large lilac "+", no photo and "Add yours" underneath, pulsing like "Your mix" on the Feed. No other button or banner.
  - It's the same whether or not anyone else has answered. With no answers it's the only thing there, with no count line.
  - If the answers can't be loaded, it still works.
  - It goes once you've answered, or the mix closes.

### Answering (from "Add yours", or "Your mix" on the Feed)

- **The prompt card**, then the search. Back goes to the rack, and keeps your song, caption and search until the pop-out closes.
- **Song search**, reusing the existing song picker's search and results.
  - On a phone, while you search, the prompt, and the caption and Submit step aside, so about four results show above the keyboard instead of one (Lewis, 15 December 2026). Once you've chosen a song, they all come back, with the chosen song kept in view.
- **Two taps:**
  1. Tapping a result selects it (highlighted, with a tick).
  2. "Submit · this one's final" sends it. Under the button: "You can still edit your caption afterwards."
  - No "are you sure?" pop-up.
- An optional caption field, "Why this one? (optional)", up to 150 characters.
- After submitting, go straight to the rack.

### Closed, and you didn't answer

- Show the rack as normal, with a small line: "You missed this one." There's no way to answer.

### The rack (overview)

- **A meta line** under the prompt: "8 answers · 4 new". (When it closes is only on the card above, Lewis, 15 December 2026: it used to be here too.)
- **A grid of CDs**, three across. Each CD has:
  - the album art cropped into a circle as its label, with the centre hole (always a true circle, whatever the shape of the art: clipped by its round corners and a clip-path, which holds on an iPhone while the CDs move);
  - its rim: **rose-gold** for your own, **rainbow** if it has an answer you haven't viewed, **silver** once viewed;
  - the answerer's avatar overlapping the bottom right;
  - the name or names underneath, then the song title.
- **Matching picks** stack into one CD: avatars overlapping, a "×2" (or "×3") badge, and names like "Sam & Riley" or "Sam, Riley & 1 other".
- **Order:** your own first, then CDs with unviewed answers, then the earliest answers.
- **The CDs deal in** one after another (a short rise and fade) the first time the rack shows in the pop-out, not again when you come back from the stories, and not at all under reduced motion. With a mouse, a CD lifts 2px on hover; every CD presses in when tapped.
- **Tapping a CD** opens the player at that answer. There's no "Play all" button (Lewis, 15 December 2026).
- **Your answer** comes after the rack, in full (a long title or artist wraps rather than being cut off), with your caption (no quotation marks) and "Edit caption".

### The player (tap through, like stories)

- **One layout, top to bottom, with or without comments** (Lewis, 15 December 2026; the sizes are one block in `src/features/mix/story-sizes.ts`, to tune by hand):
  - this week's prompt card (see above), in full;
  - progress bars, one per answer in the queue (the current one bright, the ones you've passed dimmer);
  - the answerer's avatar, name and when they answered;
  - 64px of clear space, the album cover as a sleeve (up to 300px), then 64px more. The space round it is what makes it the focus. A vinyl record slides out from behind the sleeve on the right, once, as the stories open (black, with faint white grooves, a soft shine and a plain cream label: wherever a disc comes with its sleeve, it's a record; elsewhere the discs are CDs);
  - the song title and artist on the left, "Open in Spotify" on the right and, under it, right-aligned, "3 comments" (or "1 comment") in the mix's accent, only when there are comments. Tapping it scrolls down to them. With none, nothing at all is there, not even a gap;
  - the caption, with no quotation marks;
  - a thin lilac line.
  - That part fills the screen between the top bar and the comment box. With no comments nothing comes after the line and nothing scrolls; comments come after the line, and you scroll down to see them. Comments never move anything above them.
  - **The cover is the same size with or without comments,** as in Lewis's mockups: "N comments" pushes the caption down instead, and the story runs on past the screen by that much (less the line and the space under the caption). The caption still ends at the screen's edge, with the line and the comments just below.
  - **On a shorter screen** the cover shrinks first, down to its floor, keeping the 64px either side; then the space either side shrinks, down to 16px. Past that the story scrolls even without comments.
  - **The floor** goes by the story's own height (the screen less the notch, the top bar, the comment box and the home bar) (Lewis, 15 December 2026):
    - 240px when the story has 650px or more (an iPhone 14 to 16 or bigger from the Home Screen);
    - easing down to 160px when it has 530px or less (an iPhone SE from the Home Screen, or a phone's browser with its toolbars showing);
    - about 222–226px on a 12 or 13 mini or an X from the Home Screen.
  - Measured with a two-line prompt (15 December 2026): no answer scrolls on any of these, whatever its caption, except on an iPhone SE in Safari (49–91px with a caption) and a 360×640 Android browser (4px with a full caption). A longer prompt (prompts can be up to 200 characters) makes long captions scroll on the smaller phones: a 200-character prompt scrolls 27–29px on a mini and up to 60px on an SE from the Home Screen.
  - **Lewis accepted those exceptions** (15 December 2026) rather than shrink the story further: he keeps prompts to about two lines (about 60 characters), and an iPhone SE in Safari is rare, as iPhone users run Radia from the Home Screen (the setup asks for it, and notifications need it).
  - The sizes are one block in `src/features/mix/story-sizes.ts`, to tune by hand.
  - The size is worked out from the screen, not the part that scrolls, so the keyboard coming up for a comment never resizes the story.
  - The comment box is pinned at the bottom, 40px tall with one line, with a thin line above it.
- **Navigation:** tap the right half of the story for the next answer and the left half to go back (taps in the comments, and on buttons and links, don't). After the last one, return to the rack.
  - Faint arrows either side of the cover show this (Lewis, 15 December 2026, as a friend couldn't tell how to move on). They're level with the cover and scroll with it, so they never sit over the comments: "Previous answer", dimmed on the first answer (where it does nothing, but keeps the keyboard's focus), and "Next answer", called "Back to everyone’s answers" on the last (leaving the stories moves the focus to the pop-out's heading). They're real buttons, so screen readers can move between answers too, and each new answer is announced ("Sam’s answer, 2 of 3"). While you're typing a comment, tapping an arrow only puts the keyboard away, as a tap on the story does.
  - Each new answer starts at the top. Moving on is instant: every cover in the queue is fetched as the stories open.
- **Previews, as on Instagram:** each answer's 30-second preview plays by itself, from the start, as soon as it's shown (the tap that opens the stories or moves on starts it, so phones allow the sound). There's no playback progress bar (the bars at the top show which answer you're on).
  - A faint, see-through play button over the middle of the sleeve pauses and plays it, with a thin ring that fills as it plays (like the Sunday reveal's button). If the phone won't start it by itself, or it can't play (offline, say), the button shows play and can be tried again.
  - A small mute button (a 32px faint circle in the same see-through style, 44px to tap) sits in the sleeve's top-right corner (as in Lewis's mock-ups of 15 December 2026, keeping the space round the cover clear). Muted, the preview keeps playing silently, so unmuting picks it up. The choice is remembered on the device for every answer.
  - For the admin centre, as with other previews: the wait from the tap to the sound is timed, and a tap on play that starts it from the beginning counts as a playback once it plays. Starting by itself isn't a playback.
  - It stops when you go back to the rack or leave the pop-out. With no preview at all, there's no play or mute button, and "No preview for this one" sits on the cover where the play button would be, so it takes no room in the story.
- **Comments:** same rules as comments on picks (up to 500 characters, any time, no notifications). Each shows the writer's photo, their name in bold then their words, when underneath, and a small heart with its number at the right (Lewis, 2 January 2027). The most liked come first, as on posts. Posting scrolls to your comment, on top. Each answer's box keeps its own words, so a draft (or a comment that couldn't be posted) never follows you to another answer. While you're typing, a tap on the story only puts the keyboard away.
- **An answer counts as viewed once it's shown in the player.** That's when it turns from rainbow to silver. Opening the rack alone doesn't mark anything as viewed.

## Feed story bar (permanent)

- **Placement:** a row at the very top of the Feed's content, above the posts. It scrolls away with the Feed and is not pinned. It shows all week.
- **The lines above the CDs:** "Midweek Mix" in handwriting (lilac-pink), then the prompt in Outfit on the line below, whole, wrapping onto more lines if it's long (Lewis, 15 December 2026: it used to share the first line and be cut off with "…", which hid most of a typical prompt).
- **The CDs:** about 66px, with the person's photo in the middle. A rainbow rim means unviewed, a silver rim means viewed, and the name sits underneath. The row scrolls sideways.
- **First CD, "Your mix":**
  - open and you haven't answered: a dashed outline with a "+", which opens the song search straight away (`/mix?add=1`). It pulses gently (a lilac ring rippling out) until you answer or the mix closes, unless the phone asks for reduced motion (Lewis, 15 December 2026);
  - you've answered: your CD, which opens the player at yours;
  - closed and you didn't answer: an empty silver CD, which opens the rack.
- **Then everyone else:** unviewed first, then earliest answer first.
- **Tapping someone** opens the player at that person, whether or not you've answered.
- **Hide the bar while the Sunday reveal animation is playing.**
- Hide it entirely if no prompt has opened yet.
- **As built (run 5, 12 December 2026):**
  - Your own CD has the rose-gold rim, as in the rack. Viewed names under the CDs are dimmer.
  - "Opens the player at that person" is the pop-out's address `/mix?person=<their user ID>`: the stories start at their answer, with every answer queued in rack order (even inside a stacked CD), and the back arrow goes to the rack. If their answer can't be seen, the pop-out opens as usual.
  - Each answer's preview starts by itself there too: the tap on the bar plays a moment of silence on the stories' audio element (kept for the whole visit), which is what lets an iPhone play it once the pop-out has loaded. Unless you've muted the stories, that silence may pause music playing in another app, even when the answer turns out to have no preview (the bar can't know). A start like this has no tap of its own, so the admin centre doesn't time it.
  - Answers viewed in the pop-out turn silver on the bar as soon as it closes, without reloading.
  - "While the reveal animation is playing" means while posts are still unveiling on the Feed opened as the reveal (`/feed?reveal=1`, from Home's banner or the notification). Once they all have, the bar comes back the next time you're at the top of the page, so it never appears above you while you're reading. With nothing to animate (no posts, posts that couldn't load, reduced motion, or all unveiled earlier on this device) it shows straight away. "Replay the reveal" hides it again.
  - The bar arrives together with the posts (one loading placeholder), so neither pushes the other down. If the mix can't be loaded, the Feed carries on without the bar.

## How the code is organised

Everything is in `src/features/mix/`. Each file does one job:

- **The pop-out:** `popout.tsx` is the window (its top bar, swiping down, going back). `panel.tsx` decides which view shows inside it, and moves between the rack, the song search and the stories.
- **`panel-scroll.tsx`** is the part of every view that scrolls. Its `keepOpen` stops a swipe down from throwing away something you've started.
- **The rack:** `rack.ts` (which CDs, in what order) and `rack-view.tsx`.
- **Answering:** `answering.tsx`, with `use-search-room.ts` (what steps aside on a phone while you search, decided by `search-room.ts`).
- **Your answer:** `your-answer.tsx`. Its caption box, `caption-field.tsx`, is the same one as in answering, and the count is shared with the Sunday picker (`src/features/pick/caption-count.tsx`).
- **The stories:**
  - `player-view.tsx` lays out one story;
  - `story-stage.tsx` is its cover, and `story-controls.tsx` the arrows, play and mute buttons;
  - `use-story-steps.ts` moves between answers (taps, arrows and keys);
  - `use-story-comments.ts` keeps each answer's draft and posts comments, on the code shared with Feed posts (`src/features/reactions/`);
  - `story-audio.ts` is the previews' sound, on the player shared with every other preview (`src/features/previews/`), and `story-sizes.ts` has the sizes.
- **The Feed's story bar:** `feed-bar.tsx`, `bar-view.tsx` and `bar.ts`. **Home's CD:** `home-cd.tsx`.

## Not now (don't build)

- The CD wallet archive of past mixes. Only make sure the data supports it.
- A "Past mixes" link at the bottom of the rack, which comes with the archive.
- Any notifications for the mix, including comments on mix answers.
- Counting the mix towards streaks.
- "Seen by" lists, Radia-wide totals, and "New!" markers.

## Runs

All five runs happen on `lewis/feat-midweek-mix`, following `docs/development-process.md` and `CLAUDE.md`:
- test database only;
- commit each step;
- plain-language updates;
- pushing the branch gives a Vercel preview on the test database.

The pull request is opened only after run 5, so friends never see a half-built feature. The database is shared, so agree in the group chat before running `test:db` or changing it.

1. **`midweek-mix-data`: the data and privacy rules.** Nothing visible.
   - The four tables, row-level security, the "who has answered" function and the song lock.
   - Regenerate the types.
   - Add `test:db` cases for:
     - a stranger, a friend and a group-mate;
     - before and after answering;
     - before and after closing;
     - changing the song (refused);
     - editing the caption (allowed);
     - answering after closing (refused);
     - future prompts (hidden).
   - Add a script, test project only, that creates test prompts open for a few minutes, so later runs can be tried without waiting a week.
2. **`midweek-mix-home`: Home.** The header, the CD in both states with the tape and the glow, the removed line, and the stereo spacing. Tapping the CD can open a placeholder until run 3.
3. **`midweek-mix-answer`: the pop-out and answering.**
   - The pop-out and the pinned prompt.
   - Who has answered, search, and the two-tap submit.
   - Editing the caption.
   - The "missed it" and empty states.
4. **`midweek-mix-view`: viewing.**
   - The rack, including matching picks.
   - The player (stories), with previews that play by themselves and a small mute button (changed after the run: no progress bar).
   - Viewed records.
   - Comments under each answer in the stories.
5. **`midweek-mix-story-bar`: the Feed story bar.** Built on 12 December 2026 in the normal flow (not `/feature`), at Lewis's request.

**Then the pull request.**
1. Run `npm run gate -- --db` and the `code-reviewer` agent against this master spec.
2. Open the pull request with a list of things to try on the preview.
3. A co-owner applies the migrations to the live database just before merging, then merges.
4. Before the first Tuesday, add the first prompts in the live project's Table Editor.
