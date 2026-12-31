import { shiftDay } from "../dates";

// The Overview's period, from its address (?range=).
export type ActivityRange = "30" | "90" | "all";

export function parseActivityRange(value: string | string[] | undefined): ActivityRange {
  return value === "90" || value === "all" ? value : "30";
}

// The period's first Brisbane day (today is its last), or null for all time.
export function firstDayOf(range: ActivityRange, today: string): string | null {
  return range === "all" ? null : shiftDay(today, 1 - Number(range));
}

// The most revealed weeks the weekly charts show, and the most join weeks in
// the cohort table.
export const CHART_WEEKS = 26;
