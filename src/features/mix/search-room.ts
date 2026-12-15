// Whether the Midweek Mix's answering view makes room for the search's
// results above a phone's keyboard (Lewis, 15 December 2026: with the
// keyboard up, only one result showed). While it does, the prompt, who has
// answered, and the caption and Submit all step aside, so the search box
// sits under the top bar and about four results show.
//
// It starts the moment the search box has the keyboard, and lasts until the
// search is settled: you chose a song, or the keyboard went with a song still
// chosen (see SETTLE_MS), or the box is empty. The keyboard going isn't
// enough by itself, because tapping a result takes the keyboard away before
// the tap lands: if anything came back then, the results would jump under
// your finger or be covered, and the tap would miss the song. (Once things
// come back, the panel keeps the chosen song in view.)
//
// On a computer nothing moves.
export function searchMakesRoom({
  phone,
  focused,
  query,
  settled,
}: {
  phone: boolean;
  focused: boolean; // the search box has the keyboard
  query: string; // what's typed in it
  settled: boolean; // since it last had the keyboard, a song was chosen, or the keyboard went with one chosen
}): boolean {
  if (!phone) return false;
  return focused || (query.trim() !== "" && !settled);
}

// When the keyboard goes without a song being tapped (Search pressed, or a
// tap outside the results) but one is still chosen from before, the search
// counts as settled this long afterwards. A tap on a result lands well
// within it (phones send the tap's events together as the finger lifts).
export const SETTLE_MS = 300;
