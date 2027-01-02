import "server-only";
import { loadMixPrompts } from "@/features/admin/data";
import { clientFor, loadRow, loadRows } from "@/features/admin/data/call";
import { brisbaneDay, shiftDay, WEEK_MS } from "@/features/admin/dates";
import { sum } from "@/features/admin/numbers";
import type { Compared, ReportFigures, ReportShare } from "./shape";

// A weekly report's own figures, from the same database functions as the
// dashboard's. Worked out here, not by Claude, and as the app's server, as
// nobody is logged in when a report is written.
//
// Only what's over: the given reveal and those before it, complete Brisbane
// days, and Midweek Mixes that have closed.

const CHART_REVEALS = 8;
const CHART_DAYS = 28;
const MIXES = 4;

const AS_SERVER = { asServer: true };

// Throws if any of them can't be loaded.
export async function reportFigures(revealAt: number, now: number): Promise<ReportFigures> {
  const db = await clientFor(AS_SERVER);
  const today = brisbaneDay(now);
  const daysAgo = (days: number) => shiftDay(today, -days);
  const yesterday = daysAgo(1);
  const reveals = Array.from({ length: CHART_REVEALS }, (_, index) => revealAt - (CHART_REVEALS - 1 - index) * WEEK_MS);

  const [picks, weeks, activity, playbacks, joined, mixes] = await Promise.all([
    Promise.all(reveals.map((at) => loadRow(db, "picks for the report", "admin_pick_rate", { p_reveal_at: new Date(at).toISOString() }))),
    loadRows(db, "picking again for the report", "admin_retention_weeks", { p_latest: new Date(revealAt).toISOString(), p_weeks: CHART_REVEALS }),
    loadRows(db, "activity for the report", "admin_daily_activity", { p_from: daysAgo(CHART_DAYS), p_to: yesterday }),
    loadRows(db, "plays for the report", "admin_daily_playbacks", { p_from: daysAgo(14), p_to: yesterday }),
    loadRows(db, "the days people joined for the report", "agent_join_days", undefined as never),
    loadMixPrompts(AS_SERVER),
  ]);

  // The last 7 complete days and the 7 before them. Null for days from before
  // the first account, as there was nothing to measure.
  const began = joined[0]?.day;
  const compare = (measure: (from: string, to: string) => number): Compared<number> => {
    const over = (from: string, to: string) => (began !== undefined && began <= from ? measure(from, to) : null);
    return { now: began !== undefined && began <= yesterday ? measure(daysAgo(7), yesterday) : null, before: over(daysAgo(14), daysAgo(8)) };
  };
  const between =
    <Row extends { day: string }>(rows: readonly Row[], value: (row: Row) => number) =>
    (from: string, to: string) =>
      sum(rows.filter(({ day }) => day >= from && day <= to).map(value));
  const people = between(activity, (row) => row.active_users);
  const joinedBetween = between(joined, (row) => row.accounts);

  const picked = picks.map((week) => share(week?.picked, week?.eligible));
  const again = reveals.map((at) => {
    const week = weeks.find((one) => Date.parse(one.reveal_at) === at);
    return share(week?.picked_again, week?.previous_picked);
  });
  const lastTwo = (shares: (ReportShare | null)[]): Compared<ReportShare> => ({ now: shares.at(-1) ?? null, before: shares.at(-2) ?? null });
  const chart = (shares: (ReportShare | null)[]) => shares.flatMap((one, index) => (one ? [{ revealDate: brisbaneDay(reveals[index]), ...one }] : []));

  return {
    headline: {
      picked: lastTwo(picked),
      pickedAgain: lastTwo(again),
      dailyActive: compare((from, to) => Math.round((people(from, to) / 7) * 10) / 10),
      visits: compare(between(activity, (row) => row.visits)),
      plays: compare(between(playbacks, (row) => row.plays)),
      accounts: compare((_from, to) => joinedBetween("", to)),
      newAccounts: compare(joinedBetween),
    },
    charts: {
      picked: chart(picked),
      pickedAgain: chart(again),
      dailyActive: activity.filter(({ day }) => began !== undefined && day >= began).map((row) => ({ day: row.day, people: row.active_users })),
    },
    mixes: mixes
      .filter(({ closesAt }) => Date.parse(closesAt) <= now)
      .slice(-MIXES)
      .map(({ opensOn, eligible, opened, answers }) => ({ opensOn, eligible, opened, answers })),
  };
}

// Null when there was nobody to measure, never a made-up 0.
const share = (count = 0, outOf = 0): ReportShare | null => (outOf > 0 ? { count, outOf } : null);
