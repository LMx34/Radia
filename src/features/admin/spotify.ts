import type { ChosenFrom } from "@/features/spotify/listening";
import type { LookupFailure } from "@/lib/music/service";

// The admin centre's sums for Spotify lookups: song searches and the lookup
// when a pick or Midweek Mix answer is saved, each made with the person's own
// Spotify connection ("user") or Radia's keys ("app"). The rows come from
// admin_spotify_lookups(), counts only. Pure, so the figures are tested
// without a database.

export type SpotifyLookupRow = {
  day: string; // Brisbane date, YYYY-MM-DD
  // Stub for /feature spotify-listening: "suggestions" and "playlists" added.
  action: "search" | "save" | "suggestions" | "playlists";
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
  // Stub for /feature spotify-listening: Partial, so the wider Action still type-checks.
  const actionOrder: Partial<Record<Action, number>> = { search: 0, save: 1 };
  return [...groups.values()].sort(
    (a, b) =>
      a.day.localeCompare(b.day) || (actionOrder[a.action] ?? 2) - (actionOrder[b.action] ?? 2) || a.reason.localeCompare(b.reason),
  );
}

// Stub for /feature spotify-listening: replaced by the implementation.
export type SongChoiceRow = { day: string; kind: "pick" | "mix"; source: ChosenFrom; choices: number };

// Stub for /feature spotify-listening: replaced by the implementation.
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

// Stub for /feature spotify-listening: replaced by the implementation.
export function choiceShares(
  rows: SongChoiceRow[],
  kind: "pick" | "mix",
): { source: ChosenFrom; choices: number; share: number | null }[] {
  void rows;
  void kind;
  return [];
}
