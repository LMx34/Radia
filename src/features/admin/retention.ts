// The Overview's retention figures: shares per revealed week, and cohorts by
// join week. Pure, so it can be tested without a database.

// `count` of the `outOf` people measured for the reveal at `revealAt`.
export type WeekShare = { revealAt: number; count: number; outOf: number };

// The accounts whose first reveal was `firstRevealAt`, and how many of them
// picked in each revealed week since: `picked[0]` is week 1, that first reveal.
export type CohortRow = { firstRevealAt: number; accounts: number; picked: number[] };

// Without the weeks at the start that had nobody to measure. Later ones stay,
// as gaps in the chart.
export function trimLeadingEmpty(weeks: WeekShare[]): WeekShare[] {
  const first = weeks.findIndex((week) => week.outOf > 0);
  return first === -1 ? [] : weeks.slice(first);
}

// One row per join week, newest first, from the database's row per join week
// per revealed week (in any order).
export function groupCohorts(rows: { firstRevealAt: number; week: number; accounts: number; picked: number }[]): CohortRow[] {
  const cohorts = new Map<number, CohortRow>();
  for (const row of [...rows].sort((a, b) => b.firstRevealAt - a.firstRevealAt || a.week - b.week)) {
    const cohort = cohorts.get(row.firstRevealAt) ?? { firstRevealAt: row.firstRevealAt, accounts: row.accounts, picked: [] };
    cohort.picked.push(row.picked);
    cohorts.set(row.firstRevealAt, cohort);
  }
  return [...cohorts.values()];
}
