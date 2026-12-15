// What steps aside on the Midweek Mix's answering view while you search on a
// phone, so the results have room above the keyboard (Lewis, 15 December
// 2026: with the keyboard up, only one result showed).
//
// From the moment the search box has the keyboard, the prompt, who has
// answered, and the caption and Submit all step aside, so the search box
// sits under the top bar and about four results show.
//
// Nothing comes back until the search is settled: you chose a song, or the
// keyboard went with a song still chosen (see SETTLE_MS). The keyboard going
// isn't enough by itself, because tapping a result takes the keyboard away
// before the tap lands: if anything came back then, the results would jump
// under your finger or be covered, and the tap would miss the song.
//
// Once it's settled, the prompt and the caption and Submit come back. Who has
// answered stays aside until the box is empty, so the songs don't move: the
// one you chose stays where you tapped it. (The prompt also waits for the
// keyboard to go, as the pop-out hides it while a keyboard is up.)
//
// On a computer nothing moves.
export function answeringLayout({
  phone,
  focused,
  query,
  settled,
}: {
  phone: boolean;
  focused: boolean; // the search box has the keyboard
  query: string; // what's typed in it
  settled: boolean; // since it last had the keyboard, a song was chosen, or the keyboard went with one chosen
}): { showPrompt: boolean; showAnswerers: boolean; showForm: boolean } {
  const typed = query.trim() !== "";
  if (!phone || (!focused && !typed)) return { showPrompt: true, showAnswerers: true, showForm: true };
  if (focused || !settled) return { showPrompt: false, showAnswerers: false, showForm: false };
  return { showPrompt: true, showAnswerers: false, showForm: true };
}

// When the keyboard goes without a song being tapped (Search pressed, or a
// tap outside the results) but one is still chosen from before, the search
// counts as settled this long afterwards. A tap on a result lands well
// within it (phones send the tap's events together as the finger lifts).
export const SETTLE_MS = 300;
