// What steps aside on the Midweek Mix's answering view while you search on a
// phone, so the results have room above the keyboard (Lewis, 15 December
// 2026: with the keyboard up, only one result showed).
//
// - The top (the pinned prompt and who has answered) steps aside from the
//   moment the search box has the keyboard until the box is empty again,
//   so the search box sits under the top bar.
// - The caption and Submit step aside from then until you've chosen a song
//   (or emptied the box). They're no use before that, as Submit needs a song.
//
// Nothing comes back when the keyboard goes: tapping a result takes the
// keyboard away first, and if the top came back then, the results would
// jump down under your finger, or if the caption and Submit did, they'd
// cover the lower ones, before the tap landed (so it missed the song).
//
// On a computer nothing moves.
export function answeringLayout({
  phone,
  focused,
  query,
  chosen,
}: {
  phone: boolean;
  focused: boolean; // the search box has the keyboard
  query: string; // what's typed in it
  chosen: boolean; // a song is selected
}): { showTop: boolean; showForm: boolean } {
  if (!phone) return { showTop: true, showForm: true };
  const searching = focused || query.trim() !== "";
  return { showTop: !searching, showForm: !searching || (chosen && !focused) };
}
