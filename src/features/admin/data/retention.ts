import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { brisbaneDay, startOfDay, WEEK_MS } from "../dates";
import { groupCohorts, trimLeadingEmpty, type CohortRow, type WeekShare } from "../retention";
import { loadRows } from "./call";
import { CHART_WEEKS, firstDayOf, type ActivityRange } from "./range";

// The revealed weeks in the chart's period, oldest first (never starting with
// weeks that had nobody to measure), and the latest join weeks.
export type Retention = {
  // Of the people who picked the week before, those who picked again.
  pickedAgain: WeekShare[];
  // Of the accounts whose first reveal it was, those who picked.
  firstPicks: WeekShare[];
  // Of the people who picked, those who opened the reveal within 24 hours.
  // Only reveals since tracking began that are at least 24 hours old.
  revealOpens: WeekShare[];
  opensTrackedSince: number | null;
  // The latest CHART_WEEKS join weeks, newest first, whatever the period.
  cohorts: CohortRow[];
};

// Loaded apart from loadOverview, so if these can't be loaded the rest of the
// Overview still shows.
export async function loadRetention(range: ActivityRange): Promise<Retention> {
  const db = await createClient();
  const { now, previous } = await getRevealTimes();
  const from = firstDayOf(range, brisbaneDay(now));
  const count = from === null ? CHART_WEEKS : Math.min(CHART_WEEKS, Math.floor((previous - startOfDay(from)) / WEEK_MS) + 1);
  const latest = new Date(previous).toISOString();
  const [weeks, cohorts] = await Promise.all([
    loadRows(db, "the retention figures", "admin_retention_weeks", { p_latest: latest, p_weeks: count }),
    loadRows(db, "the join weeks", "admin_cohorts", { p_latest: latest, p_weeks: CHART_WEEKS }),
  ]);

  const rows = weeks.map((row) => ({
    ...row,
    revealAt: Date.parse(row.reveal_at),
    // Null when there's no final figure, whatever the generated types say.
    opened: row.opened as number | null,
  }));
  const trackedSince = (weeks[0]?.tracked_since as string | null | undefined) ?? null;
  return {
    pickedAgain: trimLeadingEmpty(rows.map((row) => ({ revealAt: row.revealAt, count: row.picked_again, outOf: row.previous_picked }))),
    firstPicks: trimLeadingEmpty(rows.map((row) => ({ revealAt: row.revealAt, count: row.new_picked, outOf: row.new_accounts }))),
    revealOpens: trimLeadingEmpty(
      rows.flatMap((row) => (row.opened === null ? [] : [{ revealAt: row.revealAt, count: row.opened, outOf: row.picked }])),
    ),
    opensTrackedSince: trackedSince === null ? null : Date.parse(trackedSince),
    cohorts: groupCohorts(
      cohorts.map((row) => ({ firstRevealAt: Date.parse(row.first_reveal_at), week: row.week, accounts: row.accounts, picked: row.picked })),
    ),
  };
}
