// The admin centre's sums for saving weeks to Spotify
// (src/features/admin/spotify.ts, pure): the completion rate of a week, the
// share of connected people who saved it (savers of connected, as a
// percentage to one decimal place, half up), from admin_spotify_week_saves'
// rows. (The lookups' action save-week is checked on the Performance page,
// save-week-page.test.ts.)
import { describe, expect, it } from "vitest";
import { completionRate, type WeekSaveRow } from "@/features/admin/spotify";

const week = (savers: number, connected: number | null): WeekSaveRow => ({
  revealAt: "2026-12-20T03:00:00.000Z",
  feedCreated: 3,
  feedUpdated: 1,
  groupCreated: 2,
  groupUpdated: 0,
  savers,
  connected,
});

describe("completionRate", () => {
  it("gives savers of connected as a percentage", () => {
    expect(completionRate(week(3, 8))).toBe(37.5);
    expect(completionRate(week(1, 4))).toBe(25);
  });

  it("rounds to one decimal place, half up", () => {
    // 1 of 16 is 6.25%; 1 of 3 is 33.33…%; 2 of 3 is 66.66…%.
    expect(completionRate(week(1, 16))).toBe(6.3);
    expect(completionRate(week(1, 3))).toBe(33.3);
    expect(completionRate(week(2, 3))).toBe(66.7);
  });

  it("gives 0 when nobody saved, and 100 when everyone connected did", () => {
    expect(completionRate(week(0, 5))).toBe(0);
    expect(completionRate(week(5, 5))).toBe(100);
  });

  it("gives null when connected is null (no job runs that week) or 0", () => {
    expect(completionRate(week(2, null))).toBeNull();
    expect(completionRate(week(0, 0))).toBeNull();
  });
});
