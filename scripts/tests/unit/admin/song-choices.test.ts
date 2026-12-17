// The admin centre's sums for where songs were chosen
// (src/features/admin/spotify.ts, pure): picks' and Midweek Mix answers'
// sources over the period (choiceShares, from admin_song_choices' rows). The
// new lookup actions (suggestions and playlists) are checked on the
// Performance page (listening-page.test.ts).
import { describe, expect, it } from "vitest";
import { choiceShares, type SongChoiceRow } from "@/features/admin/spotify";

const choice = (day: string, kind: SongChoiceRow["kind"], source: SongChoiceRow["source"], choices: number): SongChoiceRow => ({
  day,
  kind,
  source,
  choices,
});

// Two days of picks and answers, given out of order.
const CHOICES: SongChoiceRow[] = [
  choice("2026-12-16", "pick", "search", 4),
  choice("2026-12-15", "pick", "suggestion", 2),
  choice("2026-12-15", "pick", "search", 3),
  choice("2026-12-16", "pick", "playlist", 1),
  choice("2026-12-16", "mix", "suggestion", 5),
  choice("2026-12-15", "mix", "playlist", 2),
  choice("2026-12-16", "pick", "suggestion", 1),
];

describe("choiceShares", () => {
  it("adds up each source's choices over the period for picks, with each share of the total", () => {
    // Picks: search 7, suggestion 3, playlist 1, of 11.
    expect(choiceShares(CHOICES, "pick")).toEqual([
      { source: "search", choices: 7, share: 63.6 },
      { source: "suggestion", choices: 3, share: 27.3 },
      { source: "playlist", choices: 1, share: 9.1 },
    ]);
  });

  it("counts only that kind, and gives every source even with none", () => {
    // Answers: suggestion 5, playlist 2, of 7.
    expect(choiceShares(CHOICES, "mix")).toEqual([
      { source: "search", choices: 0, share: 0 },
      { source: "suggestion", choices: 5, share: 71.4 },
      { source: "playlist", choices: 2, share: 28.6 },
    ]);
  });

  it("rounds each share to one decimal place, half up", () => {
    // 1 of 16 is 6.25%, 15 of 16 is 93.75%.
    expect(choiceShares([choice("2026-12-15", "pick", "playlist", 1), choice("2026-12-15", "pick", "search", 15)], "pick")).toEqual([
      { source: "search", choices: 15, share: 93.8 },
      { source: "suggestion", choices: 0, share: 0 },
      { source: "playlist", choices: 1, share: 6.3 },
    ]);
  });

  it("gives null shares when that kind has no choices", () => {
    const none = [
      { source: "search", choices: 0, share: null },
      { source: "suggestion", choices: 0, share: null },
      { source: "playlist", choices: 0, share: null },
    ];
    expect(choiceShares([], "pick")).toEqual(none);
    expect(choiceShares([choice("2026-12-15", "pick", "search", 3)], "mix")).toEqual(none);
  });
});
