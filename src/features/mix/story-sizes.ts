// The stories' layout (Lewis, 15 December 2026), in one block to tune by
// hand, like the stereo's and the Home CD's sizes. Sizes are px.
//
// - The cover has GAP of clear space above it (from the name row) and below
//   it (to the song's title), so it's what the story is about. It's up to
//   ART_MAX across.
// - The story is one layout, whether or not the answer has comments: the
//   part down to the line under the caption fills the screen between the top
//   bar and the comment box, and comments only ever come after it, below the
//   bottom of the screen (scroll down to them).
// - On a shorter screen the cover shrinks first, down to its floor
//   (ART_FLOOR), keeping the GAPs; then the GAPs shrink, down to GAP_MIN.
//   Only past that does the story scroll with no comments. (Flexbox does
//   this: see player-view.tsx.)
// - The floor is ART_MIN when the story has at least TALL_STORY of height
//   (STORY_HEIGHT: an iPhone 14 to 16 or bigger from the Home Screen),
//   easing down to ART_MIN_SHORT when it has SHORT_STORY or less (an iPhone
//   SE from the Home Screen, or a phone's browser with its toolbars showing)
//   (Lewis, 15 December 2026). It goes by the story's own height, not the
//   screen's, as the notch and home bar take a different share of each.
// - The cover stays clear of the arrows either side of it: it's at most the
//   screen's width less SIDES (on a computer, where the pop-out's middle is
//   narrower than the screen, ART_MAX is the limit anyway).
export const STORY = {
  artMax: 300,
  artMin: 240,
  artMinShort: 160,
  tallStory: 650,
  shortStory: 530,
  gap: 64,
  gapMin: 16,
  sides: 90,
  // What the story fits between, as popout.tsx and comments-view.tsx lay
  // them out: the pop-out's top bar, and the comment box with one line.
  topBar: 60,
  commentBox: 57,
  // With comments, what "N comments" adds under the song (player-view.tsx):
  // the gap under Open in Spotify (4), its line (18) and the room under it
  // (12), which with the caption's margin (10) makes its tap area 44px tall.
  countRow: 4 + 18 + 12,
  // What follows the caption: the line's margin (14), the line (1) and the
  // story's bottom padding (16).
  tail: 14 + 1 + 16,
} as const;

// The height the story fills: the screen, less the status bar, the top bar,
// the comment box and the home bar's space (popout.tsx's padding). It's
// worked out from the screen (100dvh) rather than from the part that
// scrolls, which shrinks while the keyboard is up or the page is zoomed, so
// typing a comment never resizes the story.
export const STORY_HEIGHT = `calc(100dvh - env(safe-area-inset-top) - ${STORY.topBar + STORY.commentBox}px - max(0px, env(safe-area-inset-bottom) - 0.75rem))`;

// With comments, the story runs on past the screen by what "N comments"
// adds, so the cover and the space round it are the same size with or
// without comments (as in Lewis's mockups). The caption then ends at the
// screen's edge (COUNT_ROW less TAIL past it: within the caption's own line
// spacing), with the line and the comments below.
export const STORY_HEIGHT_WITH_COMMENTS = `calc(${STORY_HEIGHT} + ${STORY.countRow}px)`;

// The cover's floor: ART_MIN for a tall story, ART_MIN_SHORT for a short one,
// and in proportion in between.
const EASE = (STORY.artMin - STORY.artMinShort) / (STORY.tallStory - STORY.shortStory);
export const ART_FLOOR = `clamp(${STORY.artMinShort}px, ${STORY.artMinShort}px + (${STORY_HEIGHT} - ${STORY.shortStory}px) * ${EASE}, ${STORY.artMin}px)`;

// How big the cover can be: ART_MAX, or less on a narrow screen.
export const ART_LIMIT = `min(${STORY.artMax}px, 100vw - ${STORY.sides}px)`;
