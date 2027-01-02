---
paths:
  - "src/app/(app)/feed/**"
  - "src/app/(app)/posts/**"
  - "src/app/(app)/people/**"
  - "src/features/posts/**"
  - "src/features/reactions/**"
  - "src/features/golden-record/**"
  - "src/features/streaks/**"
  - "src/components/bottom-sheet.tsx"
  - "src/features/reveal/sequence.tsx"
  - "src/features/reveal/progress.ts"
  - "src/features/reveal/burst.tsx"
  - "src/features/pick/preview-button.tsx"
  - "src/features/previews/**"
  - "src/components/avatar.tsx"
  - "src/features/navigation/back-link.tsx"
---

# Feed, posts and profiles

## Feed

- **What it shows.** The most recent revealed week, from everyone you're connected to, as one Instagram-style vertical scroll. Each person appears only once.
- **Each post is compact,** so the next one peeks in on a phone. It has:
  1. the name and avatar at the top, with small coloured tags for the groups you share;
  2. the album cover, about two-thirds of the width, with its colours glowing softly behind it and a button to play the 30-second preview;
  3. the song title and artist, with a small "E" badge (muted lilac, `src/components/explicit-badge.tsx`) beside the title when Spotify marks the song explicit;
  4. an action row: a heart, comments, the golden record with its number, and a small "Open in Spotify" pill with Spotify's logo;
  5. "Liked by Sam and 3 others", with up to three small faces;
  6. the caption, after the person's name in bold, with no quotation marks, in white and a little larger than the comments;
  7. the two most liked original comments (never replies), smaller and muted, with names in lilac, each cut off after two lines;
  8. then "View all N comments" (N counts replies too), or a quiet "Add a comment…" when there are none.
- **Captions and comments must be easy to tell apart.** 
- **Before the very first reveal,** the Feed shows a friendly empty state.
- **The notifications pill** (Ben, 26 December 2026): after every 5th post (or after the last one, on a Feed of 1 to 4 posts), a pill as wide as a post and about as tall as its header row: a bell, "Never miss the reveal", "Turn on notifications" (muted) and "Already done".
  - Everyone was asked again (Ben, 29 December 2026). It shows where this device's notifications are off or blocked, or on an iPhone browser that needs the Home Screen app first, unless the account's `notificationsAnswer` is `"declined"` ("Don’t ask me again", or turned off in Settings). The device's state is only known in the browser, so nothing shows while it's being checked.
  - "Already done" checks the device. If notifications are on, it saves `"on"` and every pill goes at once; if not, the pill says "They’re not on for this device yet" and stays. Turning them on in the setup hides every pill too (`src/features/first-run/pill-device.ts`, shared by all the pills in the tab).
  - Tapping it opens the first-run setup over the Feed, as "Show the setup again" would, and closing it keeps your place.
  - It's never a post: it goes in `RevealSequence`'s `after` slot, isn't counted, and hides while the reveal is unveiling posts.
  - Code: `src/features/first-run/feed-pill.tsx` (the look), `feed-pill-slot.tsx` (when it shows), `feed-pill-places.ts` (where).
- **The Midweek Mix story bar** sits above everything (`src/features/mix/feed-bar.tsx`, `bar-view.tsx`, `bar.ts`; the full rules are in `docs/specs/midweek-mix.md`, "Feed story bar").
  - It loads in the same `<Suspense>` as the posts, so neither pushes the other down.
  - It hides while the reveal is unveiling posts, and comes back once you're at the top of the page afterwards (`src/features/reveal/playing.ts`, set by `RevealSequence`, or by `NothingToReveal` when there are no posts or they couldn't load). It also hides when no prompt has opened.
  - Tapping someone opens `/mix?person=<user ID>` (the stories at their answer). The tap readies the stories' sound for iPhones (`primeStoryAudio` in `src/features/mix/story-audio.ts`).

## Shared code for likes and comments

Posts and Midweek Mix answers share one set of code, in `src/features/reactions/`. Change something there and both change.

- **`targets.ts`** has the `CommentTarget` and `LikeTarget` interfaces: how one kind of thing finds, saves and refuses a comment or a like, and who is told. Posts have one (`src/features/posts/target.ts`) and the mix has one (`src/features/mix/target.ts`). Something new to like or comment on needs its own, plus server actions that call `saveComment` and `saveLike` (`save.ts`).
- **On screen:** `use-likes.ts` and `use-comments.ts` (instant changes that go back if saving fails), `heart.tsx`, `likers-list.tsx`, `comment-threads.tsx`, `comment-box.tsx` and `draft.ts` (what's in a comment box).
- **`rows.ts`** turns database rows into people and comments. The queries are in `src/lib/db/`.
- **Kept different on purpose:**

| | Posts | Midweek Mix answers |
|---|---|---|
| Your own | no heart | a heart that does nothing |
| Festive hearts | yes | no |
| Names | link to profiles | not links |
| Deleting comments | yours, and any on your post | never |
| Told about a comment | the owner and the person replied to | only the person replied to |
| Comment box | one for the post | a draft for each answer |

## Shared code for playing previews

Every 30-second preview is played by the `PreviewPlayer` class in `src/features/previews/player.ts`: trying each address in turn, what to do when a phone refuses, one preview at a time, and what's counted and timed for the admin centre. Its `start` and `toggle` must call the audio element's `play()` before waiting for anything, or iPhones refuse the sound. Try any change to it on a real iPhone.

- **The round play button** (`src/features/pick/preview-button.tsx`) is on posts, Home and song search. **The stories** (`src/features/mix/story-audio.ts`) add one audio element kept for the visit, the silence that readies it, and muting.
- **`play-symbol.tsx`** has the symbol, ring and label both draw. **`sources.ts`** has the addresses for a search result, and which service an address is from.
- **Kept different on purpose:**

| | The round button | The stories |
|---|---|---|
| Starts | only when tapped | by itself, as each answer shows |
| Counts as a playback | a tap from the beginning, with the post's pick ID | a tap on play from the beginning, never starting by itself |
| When it finishes | the ring empties | the ring stays full |
| Mute | no | yes, remembered on the device |

## Likes

- **Liking.** Double-tap the cover (a heart bursts out), or tap the heart. Tapping the heart again unlikes; double-tapping never unlikes.
- **Saving.** The heart fills in straight away and saves in the background. If saving fails, it goes back and a short note says so.
- **Limits.** You can't like your own post.
- **The wording.**
  - One like: "Liked by Sam".
  - More: "Liked by Sam and 3 others".
  - None: nothing.
  - It names someone else if anyone else liked it, otherwise "you".
  - A friend is named before someone who isn't one.
- **The list.** Tapping "Liked by…" opens the slide-up sheet, listing everyone who liked it, newest first. Names open profiles.
- **People who aren't your friends** (Lewis and Ben, 2 January 2027) are marked in the lists of likes and golden records and in comments, on posts and in the Midweek Mix, group-mates included. The code is `src/features/reactions/not-friend.tsx`, and `isNotFriend` decides. The Feed's preview lines never have a button in them, as each line is one button already.

## Golden records

Each week, each person gives one golden record to their favourite of the songs other people picked (Ben, 1 January 2027). The code is in `src/features/golden-record/`, and the database's rules are in `database.md`.

- **When.** From the reveal on 3 January 2027 (`GOLDEN_RECORD_FROM` in `src/config.ts`). Earlier weeks' posts show nothing about them, and ask the database nothing.
- **Giving one.** Tap the record after the comment button, on the Feed or a post's page. Tapping another post's moves it ("Your golden record moved here from Theo’s pick.", for a few seconds), and tapping the same one takes it back. It changes at once and saves in the background, like a like. It can change until the next reveal, and is final after that.
- **`GoldenRecordChoice`** goes round all the posts that share one choice, because giving one changes two posts.
- **The gold border** is only on your own choice, and only you see it. It's drawn over the post's edge (`gold-edge` in `globals.css`), so nothing moves.
- **The number** is everyone's total, the same for everybody who sees the post. Tapping it opens "Golden records": everyone who gave one, newest first.
- **Your own post, or one from an earlier week,** has nothing to tap: a gold record and the number, if it has any.
- **On a profile,** a pick that got one has a small gold record in the cover's top-right corner, with the number from two up.
- **"Meet the golden record"** (`intro.tsx`, `intro-gate.tsx`) shows over the Feed once per account, the first time there's someone else's song on it. The reveal waits until it's closed (`src/features/reveal/held.ts`). Closing it saves `goldenRecordIntro: "seen"` in the account's preferences, and notes it on the device (localStorage `radia:golden-record-intro:<user ID>`) in case that fails. "New this week" shows in the first week only.
- **Then it asks for feedback** ("How’s Radia going for you?", Ben, 2 January 2027), as the step after the golden record, whose button says "Next" when the ask follows. "Give feedback" opens the survey in its slide-up sheet, and "Maybe later", Esc and the back gesture close it. The reveal waits for the ask and the survey too.
  - **Who:** accounts from before the 3 January 2027 reveal, even if they've sent feedback before, on their first Feed with someone else's song on it.
  - **Once more** after the next reveal, unless they've sent feedback by then, then never again. Opening the survey without sending it counts as "Maybe later".
  - **Remembered** as `feedbackAsk` in the account's preferences (the reveal's time, then `"done"`), and on the device (localStorage `radia:feedback-ask:<user ID>`).
  - **Code:** `src/features/feedback/ask.ts` (the rules), `load-ask.ts`, `ask-gate.tsx`, `ask-window.tsx` and `sheet.tsx` (the survey's sheet). On the Feed, the ask and "Leave feedback" share one survey (`shared-survey.tsx`), so closing it by accident loses nothing. Both windows are `src/components/pop-up.tsx`.

## Comments

- **Where.** Comments open in the slide-up sheet over the Feed, never a new page.
- **Opening.** The comment button and "Add a comment…" open the sheet with the box focused, so the keyboard comes up.
- **The sheet** lists every comment, most liked first, from the top, with the box pinned at the bottom. With the iPhone keyboard up, it fits the space above the keyboard.
- **Posting** keeps you in the sheet: the comment appears straight away, the box clears, and the post's inline comments update. If it fails, it disappears and the words go back in the box with a note.
- **Liking comments** (Lewis, 2 January 2027), the same on posts and in the Midweek Mix (`comment-heart.tsx` and `use-comment-like.ts` in `src/features/reactions/`):
  - A small heart at the right of every comment, reply and GIF comment, with the number beside it (nothing at 0). You can like any, your own included. No double-tap, and nobody is notified.
  - Only the number is given, never who, except "♥ by author" when the person whose song or answer it is liked it. Never for their own comment.
  - It changes at once and saves in the background. If it can't be saved, it goes back, with a note beside that comment.
- **The order** (`comment-order.ts`) is most liked first, then oldest first, in the sheet, on the post's page, in the Feed's preview and in the Midweek Mix. Replies stay oldest first. It's set when they open and doesn't move as you like them; the Feed's preview keeps up with new likes, and where comments tie it shows the newest, so new ones get seen. A comment you post goes on top until you open them again.
- **Deleting** (your own comments, or any on your own post) asks first, and works the same way. Deleting a comment deletes its replies (the database does it), and the sheet adds "Its reply will be deleted too." or "Its N replies will be deleted too.".
- **Replies** (Lewis, 20 December 2026), Instagram's look without @mentions, the same on posts and in the Midweek Mix (shared parts in `src/features/reactions/replies.tsx`, threading in `src/lib/comment-threads.ts`):
  - A small "Reply" under every comment and reply puts the box into reply mode: a "Replying to Sam ×" bar above it, with nothing added to the words. × leaves reply mode and keeps the words.
  - One level deep: replying to a reply joins the same thread, under the original comment (`parent_id` is always an original comment).
  - Replies are collapsed under their comment as "View N replies", which shows them oldest first, indented with a ↳ (hidden from screen readers, which hear "Reply to Sam"), and becomes "Hide replies". Your new reply opens its thread; if it can't be saved, the words and reply mode come back with the note. Replying to a comment that's gone says "That comment has been deleted.".
- **GIFs** (Lewis, 21 December 2026; `src/features/gifs/`, helpers in `src/lib/gifs.ts`), the same on posts, in replies and in the Midweek Mix:
  - A "GIF" pill inside the comment box opens a slide-up picker: a search (GIPHY, after a short pause), Trending | Recent tabs (always opening on Trending; Recent is the last 24 GIFs posted from this device, localStorage `radia:recent-gifs`), a two-column grid and "Powered by GIPHY". PG-13 at most.
  - Tapping a GIF attaches it to the box with × ("Remove GIF"); one GIF per comment, with or without words. It goes into Recent once the comment saves. If saving fails, the words and the GIF go back.
  - A GIF comment shows its words, then the GIF (at most 200px wide, its own shape, rounded), playing, or a still frame with "reduce motion". Tapping it opens a bigger viewer. Its GIPHY title is the alt text. A GIF GIPHY has removed shows "GIF unavailable". The Feed's inline preview shows the words and a "GIF" label, never the picture.
  - GIPHY is asked only from the server (`findGifs`, logged in only), with `GIPHY_API_KEY`, which never reaches the browser. Its answers are kept in the shared server cache (`"use cache: remote"`, `giphy.ts`) because the free key has a small hourly limit. With no key, or when GIPHY fails, the picker says "GIFs aren't loading right now. Try again in a bit." and text comments carry on.
  - Images load straight from GIPHY with no referrer. Radia stores only the ID, title and size.
  - A dialog opened inside a sheet or the pop-out (the picker, the viewer) closes on its own with Esc or back: `useSlidingDialog` ignores "cancel" events and swipes that come from a dialog inside it.
- **Notifying.** A saved comment sends the post's owner a notification (`postComment` in `src/features/posts/actions.ts`; see the notifications rules), never you about your own post. A reply notifies the person replied to instead of the owner when they're the same person, so nobody gets two. Someone who can no longer see the owner's posts isn't told about a reply there (`can_see_posts_of`).
- **Length.** Comments are up to 500 characters.
- **Loading.** The Feed loads each post's comments with it (a week's worth only), so the sheet opens instantly.

## The slide-up sheet

`src/components/bottom-sheet.tsx`.

- **Closing.** Swipe it down, tap the dimmed page behind it, tap ✕, or press Esc or use the back gesture.
- **The page behind** stays exactly where it was.

## The reveal

- **Playing it.** The first visit after a reveal plays it: each post unveils in turn as you scroll, with a burst at the end.
- **Carrying on.** How many posts you've unveiled is noted on the device (localStorage `radia:reveal-progress`, for the latest reveal only, in `src/features/reveal/progress.ts`). Coming back to the Feed, or opening the reveal link again, carries on from there, so posts already unveiled stay unveiled.
  - On a full page load they look sealed until the page has loaded (the server can't know this device's progress), then switch straight to unveiled, without unveiling again.
  - Radia keeps one Feed page for `/feed` and `/feed?reveal=1`, so switching between them starts the sequence afresh (`key` in the Feed page), carrying on from this device's progress.
  - The burst (`src/features/reveal/burst.tsx`) removes itself once it's over. Radia keeps pages you've left in the background, hidden, and the browser would otherwise play it again when you come back. The same goes for the burst on Home.
- **Replaying.** "Replay the reveal" plays it again from the start.

## Post page

- **Use.** One pick on its own page, for links from elsewhere (such as a profile's grid), with its likes, its comments and the comment box.
- **Back link.** "← Back" returns to where you came from. If it was opened from a link, it says "← Feed" and goes there.

## Profile

- **The page.** "← Back" (or "← People" when opened from a link), the avatar (a photo, or a letter initial), the name, and a grid of past revealed picks, newest first.
- **Your own profile** has Settings and Log out.
- **A friend's profile** has "✓ Friends", which offers "Remove friend". A group-mate's profile has "Add friend".
