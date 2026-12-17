import type { ChosenFrom } from "@/features/spotify/listening";
import type { LookupFailure } from "@/lib/music/service";

// The admin centre's sums for Spotify lookups: song searches and the lookup
// when a pick or Midweek Mix answer is saved, each made with the person's own
// Spotify connection ("user") or Radia's keys ("app"), and loading the song
// search's suggestions and playlists (always the person's own). The rows come
// from admin_spotify_lookups(), admin_song_choices() and
// admin_spotify_play_syncs(), counts only. Pure, so the figures are tested
// without a database.

export type SpotifyLookupRow = {
  day: string; // Brisbane date, YYYY-MM-DD
  // search and save use either source; suggestions, playlists and save-week only "user".
  action: "search" | "save" | "suggestions" | "playlists" | "save-week";
  source: "user" | "app";
  outcome: "ok" | LookupFailure;
  lookups: number;
};

type Action = SpotifyLookupRow["action"];

// The source a timing's detail names: `user`, `app`, or `<source>-<reason>`.
// No detail (recorded before lookups could use people's own Spotify) or an
// unknown one counts as Radia's keys.
export function sourceOf(detail: string | null): "user" | "app" {
  return detail === "user" || detail?.startsWith("user-") ? "user" : "app";
}

// The percentage of the action's lookups made with people's own Spotify,
// failures included, to one decimal place (half up), or null when there were
// none.
export function userShare(rows: SpotifyLookupRow[], action: Action): number | null {
  let user = 0;
  let total = 0;
  for (const row of rows) {
    if (row.action !== action) continue;
    total += row.lookups;
    if (row.source === "user") user += row.lookups;
  }
  if (total <= 0) return null;
  return Math.round((user * 1000) / total) / 10;
}

// Each day's lookups for the action by source, oldest first. Days with none
// of that action are left out.
export function dailyShare(rows: SpotifyLookupRow[], action: Action): { day: string; user: number; app: number }[] {
  const days = new Map<string, { day: string; user: number; app: number }>();
  for (const row of rows) {
    if (row.action !== action) continue;
    const entry = days.get(row.day) ?? { day: row.day, user: 0, app: 0 };
    entry[row.source] += row.lookups;
    days.set(row.day, entry);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// Failed lookups by day, action and reason, both sources together. Oldest
// day first, then searches before saves, then by reason.
export function failuresByReason(
  rows: SpotifyLookupRow[],
): { day: string; action: Action; reason: LookupFailure; lookups: number }[] {
  const groups = new Map<string, { day: string; action: Action; reason: LookupFailure; lookups: number }>();
  for (const row of rows) {
    if (row.outcome === "ok") continue;
    const key = `${row.day} ${row.action} ${row.outcome}`;
    const entry = groups.get(key) ?? { day: row.day, action: row.action, reason: row.outcome, lookups: 0 };
    entry.lookups += row.lookups;
    groups.set(key, entry);
  }
  const actionOrder: Record<Action, number> = { search: 0, save: 1, suggestions: 2, playlists: 3, "save-week": 4 };
  return [...groups.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || actionOrder[a.action] - actionOrder[b.action] || a.reason.localeCompare(b.reason),
  );
}

// Picks and Midweek Mix answers per Brisbane date (when the song was chosen)
// and where the song was chosen from.
export type SongChoiceRow = { day: string; kind: "pick" | "mix"; source: ChosenFrom; choices: number };

// The play-saving job per Brisbane date: how many runs, the most connections
// one run checked, the plays saved and the people who failed, by reason.
export type PlaySyncRow = {
  day: string;
  runs: number;
  people: number;
  playsSaved: number;
  expired: number;
  quota: number;
  rateLimited: number;
  errors: number;
};

const CHOICE_SOURCES: readonly ChosenFrom[] = ["search", "suggestion", "playlist"];

// Each source's picks (or answers) over the period, with its share of them
// (one decimal place, half up), in the order search, suggestion, playlist.
// Shares are null when there were none.
export function choiceShares(
  rows: SongChoiceRow[],
  kind: "pick" | "mix",
): { source: ChosenFrom; choices: number; share: number | null }[] {
  const counts = new Map<ChosenFrom, number>(CHOICE_SOURCES.map((source) => [source, 0]));
  for (const row of rows) {
    if (row.kind !== kind || !counts.has(row.source)) continue;
    counts.set(row.source, (counts.get(row.source) ?? 0) + row.choices);
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return CHOICE_SOURCES.map((source) => {
    const choices = counts.get(source) ?? 0;
    return { source, choices, share: total > 0 ? Math.round((choices * 1000) / total) / 10 : null };
  });
}

// One week of saving to Spotify, from admin_spotify_week_saves(): playlists
// made and updated from the Feed and from groups, how many people saved, and
// the most connections the play-saving job checked in one run that week
// (null with no runs).
export type WeekSaveRow = {
  revealAt: string;
  feedCreated: number;
  feedUpdated: number;
  groupCreated: number;
  groupUpdated: number;
  savers: number;
  connected: number | null;
};

// The share of connected people who saved the week, as a percentage to one
// decimal place (half up), or null when there's nothing to divide by.
export function completionRate(row: WeekSaveRow): number | null {
  if (row.connected === null || row.connected <= 0) return null;
  return Math.round((row.savers * 1000) / row.connected) / 10;
}
