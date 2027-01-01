// loadUsageHeatmap (src/features/admin/data/usage-heatmap.ts): how many
// different people visited, picked their song and answered the Midweek Mix in
// each hour of each weekday, from the database's admin_usage_heatmap, over the
// Overview's own period. The counting itself is the database's
// (scripts/tests/database/rules.mjs).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverview, loadUsageHeatmap } from "@/features/admin/data";
import { database } from "./database";
import { heatmapOf, NOW, OVERVIEW } from "./figures";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const HEATMAP = "admin_usage_heatmap";

// A grid of 24 hours by 7 days (1 is Monday).
const gridOf = (count: (weekday: number, hour: number) => number) =>
  Array.from({ length: 24 }, (_, hour) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => count(weekday, hour)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW); // 16 December 2026 in Brisbane
  database.reset();
  database.answers(OVERVIEW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the days loadUsageHeatmap asks for", () => {
  it.each([
    ["30", "2026-11-17"],
    ["90", "2026-09-18"],
    ["all", null],
  ] as const)("asks once, for the period's Brisbane days, today included (%s)", async (range, from) => {
    await loadUsageHeatmap(range);
    expect(database.argsFor(HEATMAP)).toEqual([{ p_from: from, p_to: "2026-12-16" }]);
  });

  it("goes by Brisbane's day, which starts at 14:00 UTC", async () => {
    vi.setSystemTime(new Date("2026-12-15T13:59:59.000Z"));
    await loadUsageHeatmap("30");
    vi.setSystemTime(new Date("2026-12-15T14:00:00.000Z"));
    await loadUsageHeatmap("30");
    expect(database.argsFor(HEATMAP)).toEqual([
      { p_from: "2026-11-16", p_to: "2026-12-15" },
      { p_from: "2026-11-17", p_to: "2026-12-16" },
    ]);
  });

  it.each(["30", "90", "all"] as const)("uses the same first and last day as the daily charts (%s)", async (range) => {
    await loadOverview(range);
    await loadUsageHeatmap(range);
    expect(database.argsFor(HEATMAP)).toEqual(database.argsFor("admin_daily_activity"));
  });
});

describe("what loadUsageHeatmap gives", () => {
  it("arranges each view's counts as a row for each hour from midnight, each with the seven days from Monday", async () => {
    const counts = {
      visits: (weekday: number, hour: number) => weekday * 100 + hour,
      picks: (weekday: number, hour: number) => 1000 + weekday * 100 + hour,
      mix: (weekday: number, hour: number) => 2000 + weekday * 100 + hour,
    };
    database.answer(HEATMAP, heatmapOf(counts, "2026-12-02"));
    expect(await loadUsageHeatmap("30")).toEqual({
      visits: gridOf(counts.visits),
      picks: gridOf(counts.picks),
      mix: gridOf(counts.mix),
      visitsSince: "2026-12-02",
    });
  });

  it("gives all zeros and no first day when nothing has ever been recorded", async () => {
    database.answer(HEATMAP, heatmapOf({}, null));
    const nobody = gridOf(() => 0);
    expect(await loadUsageHeatmap("all")).toEqual({ visits: nobody, picks: nobody, mix: nobody, visitsSince: null });
  });

  it("throws when the database call fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database.fail(HEATMAP, { code: "57014", message: "Too slow" });
    const outcome = await loadUsageHeatmap("30").then(
      () => "loaded",
      () => "threw",
    );
    expect(outcome).toBe("threw");
  });

  it("asks with the admin's own login, never the secret key", async () => {
    await loadUsageHeatmap("30");
    expect(database.argsFor(HEATMAP)).toHaveLength(1);
    expect(database.secretKeyUses).toBe(0);
  });
});
