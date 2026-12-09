// How many people on Radia picked the same song as a post, that week and in
// earlier weeks, and the small line a post shows for it.

export type SongCounts = { thisWeek: number; before: number };

// Stub for /feature song-pick-counts: replaced by the implementation.
export function songCountLine(counts: SongCounts, options: { latestWeek: boolean }): string | null {
  void counts;
  void options;
  return "";
}
