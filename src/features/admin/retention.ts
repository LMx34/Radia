// The Overview's retention figures: shares per revealed week, and cohorts by
// join week. Pure, so it can be tested without a database.

export type WeekShare = { revealAt: number; count: number; outOf: number };

// `picked[0]` is week 1; one entry per revealed week.
export type CohortRow = { firstRevealAt: number; accounts: number; picked: number[] };

// Stub for /feature admin-retention-charts: replaced by the implementation.
export function trimLeadingEmpty(weeks: WeekShare[]): WeekShare[] {
  void weeks;
  return [];
}

// Stub for /feature admin-retention-charts: replaced by the implementation.
export function groupCohorts(rows: { firstRevealAt: number; week: number; accounts: number; picked: number }[]): CohortRow[] {
  void rows;
  return [];
}
