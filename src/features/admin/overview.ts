import { sum } from "./numbers";

// The Overview's sums. Pure, so they can be tested without a database.

// The share of eligible accounts that have picked: a percentage like any other.
export { percentOf as pickPercent } from "./numbers";
export { shiftDay } from "./dates";

// Whether a change is for the better (green), the worse (red) or neither.
export type ChangeTone = "better" | "worse" | "neutral";

// A KPI card's change line.
export type Change = {
  text: string; // e.g. "▲ 12 pts", already with its arrow
  tone: ChangeTone;
  against: string; // e.g. "vs last week"
};

// A KPI card's change against an earlier figure, where more is better:
// "▲ 5" (better), "▼ 7" (worse) or "No change", with `unit` after the
// number (e.g. " pts").
export function describeChange(difference: number, unit = ""): { text: string; tone: ChangeTone } {
  if (difference === 0) return { text: "No change", tone: "neutral" };
  return difference > 0
    ? { text: `▲ ${difference}${unit}`, tone: "better" }
    : { text: `▼ ${-difference}${unit}`, tone: "worse" };
}

// The same from two figures, saying what it's against. None when either is missing.
export function changeAgainst(now: number | null, before: number | null, against: string, unit = ""): Change | undefined {
  return now === null || before === null ? undefined : { ...describeChange(now - before, unit), against };
}

// How many of `days` (Brisbane days) fall between `from` and `to`, inclusive.
export function countBetween(days: string[], from: string, to: string): number {
  return days.filter((day) => day >= from && day <= to).length;
}

// The total of `values` over `count` entries ending `back` entries before
// the last (e.g. the 7 complete days before today: back 1, count 7).
export function sumWindow(values: number[], back: number, count: number): number | null {
  const end = values.length - back;
  if (end - count < 0) return null;
  return sum(values.slice(end - count, end));
}

// Of one count per day ending with today: the last 7 complete days, and the 7
// before them. Each is null without enough days, unless the missing ones count as 0.
export function completeWeeks(days: number[], missingDaysAreZero = false): { latest: number | null; before: number | null } {
  const missing = missingDaysAreZero ? Math.max(0, 15 - days.length) : 0;
  const counted = [...Array<number>(missing).fill(0), ...days];
  return { latest: sumWindow(counted, 1, 7), before: sumWindow(counted, 8, 7) };
}

// The running total at the end of each of `chartDays`: how many of `days`
// fall on or before it (e.g. accounts that existed by each day).
export function runningTotals(days: string[], chartDays: string[]): number[] {
  const sorted = [...days].sort();
  let index = 0;
  return chartDays.map((chartDay) => {
    while (index < sorted.length && sorted[index] <= chartDay) index += 1;
    return index;
  });
}
