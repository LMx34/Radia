// The admin centre's sums for Spotify lookups (src/features/admin/spotify.ts,
// pure): which source a timing's detail names, the share of an action's
// lookups that used people's own Spotify (over the period and per day), and
// failures by reason per day, from admin_spotify_lookups' rows.
import { describe, expect, it } from "vitest";
import { dailyShare, failuresByReason, sourceOf, userShare, type SpotifyLookupRow } from "@/features/admin/spotify";

const row = (
  day: string,
  action: SpotifyLookupRow["action"],
  source: SpotifyLookupRow["source"],
  outcome: SpotifyLookupRow["outcome"],
  lookups: number,
): SpotifyLookupRow => ({ day, action, source, outcome, lookups });

// Two days of searches and saves, given out of order.
const ROWS: SpotifyLookupRow[] = [
  row("2026-12-16", "search", "user", "ok", 4),
  row("2026-12-15", "search", "user", "ok", 3),
  row("2026-12-15", "search", "user", "expired", 2),
  row("2026-12-15", "search", "app", "ok", 2),
  row("2026-12-15", "search", "app", "error", 1),
  row("2026-12-15", "save", "user", "ok", 1),
  row("2026-12-15", "save", "app", "ok", 3),
  row("2026-12-16", "search", "user", "error", 2),
  row("2026-12-16", "search", "app", "error", 1),
  row("2026-12-16", "search", "app", "quota", 5),
  row("2026-12-16", "search", "user", "rate-limited", 1),
  row("2026-12-16", "save", "user", "error", 1),
];

describe("sourceOf", () => {
  it("gives user for the person's own token, successful or not", () => {
    for (const detail of ["user", "user-expired", "user-quota", "user-rate-limited", "user-error"]) {
      expect(sourceOf(detail), detail).toBe("user");
    }
  });

  it("gives app for Radia's keys, successful or not", () => {
    for (const detail of ["app", "app-quota", "app-rate-limited", "app-error"]) {
      expect(sourceOf(detail), detail).toBe("app");
    }
  });

  it("counts no detail (recorded before this feature) or an unknown one as app", () => {
    expect(sourceOf(null)).toBe("app");
    expect(sourceOf("broken")).toBe("app");
    expect(sourceOf("itunes")).toBe("app");
  });
});

describe("userShare", () => {
  it("gives the percentage of that action's lookups whose source is user, failures included", () => {
    // Searches: user 3 + 2 + 4 + 2 + 1 = 12 of 21.
    expect(userShare(ROWS, "search")).toBe(57.1);
    // Saves: user 1 + 1 = 2 of 5.
    expect(userShare(ROWS, "save")).toBe(40);
  });

  it("rounds to one decimal place, half up", () => {
    // 1 of 16 is 6.25%.
    expect(userShare([row("2026-12-15", "search", "user", "ok", 1), row("2026-12-15", "search", "app", "ok", 15)], "search")).toBe(6.3);
    // 2 of 3 is 66.66…%.
    expect(userShare([row("2026-12-15", "save", "user", "ok", 2), row("2026-12-15", "save", "app", "error", 1)], "save")).toBe(66.7);
  });

  it("gives 100 and 0 at the ends, and null for an action with no lookups", () => {
    const onlySearches = [row("2026-12-15", "search", "user", "ok", 4)];
    expect(userShare(onlySearches, "search")).toBe(100);
    expect(userShare([row("2026-12-15", "search", "app", "ok", 4)], "search")).toBe(0);
    expect(userShare(onlySearches, "save")).toBeNull();
    expect(userShare([], "search")).toBeNull();
  });
});

describe("dailyShare", () => {
  it("gives each day's lookups by source for that action, oldest first", () => {
    expect(dailyShare(ROWS, "search")).toEqual([
      { day: "2026-12-15", user: 5, app: 3 },
      { day: "2026-12-16", user: 7, app: 6 },
    ]);
  });

  it("counts only that action", () => {
    expect(dailyShare(ROWS, "save")).toEqual([
      { day: "2026-12-15", user: 1, app: 3 },
      { day: "2026-12-16", user: 1, app: 0 },
    ]);
  });
});

describe("failuresByReason", () => {
  const sorted = (rows: ReturnType<typeof failuresByReason>) =>
    [...rows].sort((a, b) => `${a.day}${a.action}${a.reason}`.localeCompare(`${b.day}${b.action}${b.reason}`));

  it("gives failures only, by day, action and reason, adding up both sources", () => {
    expect(sorted(failuresByReason(ROWS))).toEqual([
      { day: "2026-12-15", action: "search", reason: "error", lookups: 1 },
      { day: "2026-12-15", action: "search", reason: "expired", lookups: 2 },
      { day: "2026-12-16", action: "save", reason: "error", lookups: 1 },
      { day: "2026-12-16", action: "search", reason: "error", lookups: 3 },
      { day: "2026-12-16", action: "search", reason: "quota", lookups: 5 },
      { day: "2026-12-16", action: "search", reason: "rate-limited", lookups: 1 },
    ]);
  });

  it("gives nothing when every lookup succeeded, and never a success as a reason", () => {
    const fine = [row("2026-12-15", "search", "user", "ok", 9), row("2026-12-15", "save", "app", "ok", 2)];
    const withOne = [...fine, row("2026-12-15", "save", "user", "expired", 1)];
    expect(failuresByReason(fine)).toEqual([]);
    expect(failuresByReason(withOne)).toEqual([{ day: "2026-12-15", action: "save", reason: "expired", lookups: 1 }]);
  });
});
