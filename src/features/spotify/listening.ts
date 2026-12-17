import type { SongSummary } from "@/lib/music/service";

// Song suggestions from a person's own Spotify, the parts with no I/O: which
// songs they played most in the last 7 days, the words for a play count,
// whether their connection may read their playlists, and where a chosen song
// came from (for the admin centre). The server side is listening-server.ts.

// One play of a song: when it was played (as Spotify or the database gives
// the time) and the song as search results show it.
export type Play = { playedAt: string; track: SongSummary };

export type Suggestion = { track: SongSummary; plays: number };

// Where a pick or Midweek Mix answer's song was chosen from.
export type ChosenFrom = "search" | "suggestion" | "playlist";

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

// The songs played most in the 7 days before `now` (a play exactly 7 days old
// is out, one at `now` is in), with how many times each was played. A play is
// one moment, so the same time given twice (saved by Radia and read live from
// Spotify, perhaps written differently) counts once. Most plays first; a tie
// goes to the song played most recently. A song's details come from its most
// recent play.
export function topPlayed(plays: Play[], now: Date, limit = 3): Suggestion[] {
  const end = now.getTime();
  const seen = new Set<number>();
  const songs = new Map<string, { track: SongSummary; plays: number; latest: number }>();

  for (const play of plays) {
    const at = Date.parse(play.playedAt);
    if (!Number.isFinite(at) || at <= end - WINDOW_MS || at > end) continue;
    if (seen.has(at)) continue;
    seen.add(at);

    const found = songs.get(play.track.id);
    if (!found) {
      songs.set(play.track.id, { track: play.track, plays: 1, latest: at });
    } else {
      found.plays += 1;
      if (at > found.latest) {
        found.latest = at;
        found.track = play.track;
      }
    }
  }

  return [...songs.values()]
    .sort((a, b) => b.plays - a.plays || b.latest - a.latest || (a.track.id < b.track.id ? -1 : 1))
    .slice(0, Math.max(0, limit))
    .map(({ track, plays: count }) => ({ track, plays: count }));
}

export function playCountLabel(plays: number): string {
  return plays === 1 ? "1 play" : `${plays} plays`;
}

// Listing someone's playlists needs playlist-read-private, which Radia began
// asking for in December 2026: older connections don't have it.
export function hasPlaylistAccess(scopes: readonly string[]): boolean {
  return scopes.includes("playlist-read-private");
}

const CHOSEN_FROM: readonly ChosenFrom[] = ["search", "suggestion", "playlist"];

// What the form said, or "search" for anything else (it's only a figure for
// the admin centre, so a forged value just counts as search).
export function chosenFrom(value: unknown): ChosenFrom {
  return CHOSEN_FROM.find((source) => source === value) ?? "search";
}
