import "server-only";
import { GOLDEN_RECORD_FROM } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { brisbaneDay, startOfDay, WEEK_MS } from "../dates";
import { loadRow, loadRows } from "./call";
import { CHART_WEEKS, firstDayOf, type ActivityRange } from "./range";

export type GoldenRecords = {
  // Each revealed week in the period, oldest first: how many people gave one,
  // out of those who could (they'd a connection's song to choose). Weeks
  // nobody could are left out, and there are none before GOLDEN_RECORD_FROM.
  weeks: { revealAt: number; count: number; outOf: number }[];
  // By the Brisbane day each was first given, over the period.
  daily: { day: string; goldenRecords: number }[];
  // This calendar month so far, and the whole of last month.
  thisMonth: number;
  lastMonth: number;
};

// Loaded apart from loadOverview, so if it can't be loaded the rest of the
// Overview still shows. Counts only.
export async function loadGoldenRecords(range: ActivityRange): Promise<GoldenRecords> {
  const db = await createClient();
  const { now, previous } = await getRevealTimes();
  const today = brisbaneDay(now);
  const from = firstDayOf(range, today);

  const earliest = Math.max(Date.parse(GOLDEN_RECORD_FROM), from === null ? 0 : startOfDay(from));
  const count = Math.min(CHART_WEEKS, Math.floor((previous - earliest) / WEEK_MS) + 1);

  const [weeks, daily, months] = await Promise.all([
    count > 0
      ? loadRows(db, "weekly golden records", "admin_golden_record_weeks", {
          p_latest: new Date(previous).toISOString(),
          p_weeks: count,
        })
      : [],
    // A null start means all time, whatever the generated types say.
    loadRows(db, "daily golden records", "admin_daily_golden_records", { p_from: from as string, p_to: today }),
    loadRow(db, "the month's golden records", "admin_golden_record_months", { p_today: today }),
  ]);

  return {
    weeks: weeks
      .filter((week) => week.eligible > 0)
      .map((week) => ({ revealAt: Date.parse(week.reveal_at), count: week.gave, outOf: week.eligible }))
      .sort((one, other) => one.revealAt - other.revealAt),
    daily: daily.map((row) => ({ day: row.day, goldenRecords: row.golden_records })),
    thisMonth: months?.this_month ?? 0,
    lastMonth: months?.last_month ?? 0,
  };
}
