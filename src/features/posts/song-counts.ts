// How many people on Radia picked the same song as a post, that week and in
// earlier weeks, and the small line a post shows for it. The counts come
// from the song_pick_counts database function (see loadSongCounts).

export type SongCounts = { thisWeek: number; before: number };

// A post's counts with whether it's from the latest revealed week, as
// PostCard takes them (or nothing, if there are no counts).
export function withLatestWeek(
  counts: SongCounts | undefined,
  latestWeek: boolean,
): (SongCounts & { latestWeek: boolean }) | undefined {
  return counts ? { ...counts, latestWeek } : undefined;
}

// The line under a post's artist, or null when there's nothing to say.
// `latestWeek` is whether the post is from the latest revealed week ("this
// week"); an older post, opened from a profile, says "that week".
export function songCountLine(counts: SongCounts, options: { latestWeek: boolean }): string | null {
  const { thisWeek, before } = counts;
  if (!(thisWeek >= 1)) return null;
  if (thisWeek === 1 && before === 0) return "First ever pick of this song";

  const week = options.latestWeek ? "this week" : "that week";
  const now = thisWeek === 1 ? `Only pick ${week}` : `${thisWeek} picked ${week}`;
  const earlier =
    before === 0 ? "first time on Radia" : before === 1 ? "1 person before" : `${before} people before`;
  return `${now} · ${earlier}`;
}
