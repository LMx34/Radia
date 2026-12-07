// The share of eligible accounts that have picked, as a whole-number
// percentage, or null when nobody was eligible (shown as "–").
export function pickPercent(picked: number, eligible: number): number | null {
  if (eligible <= 0) return null;
  return Math.round((picked / eligible) * 100);
}

export type ChangeTone = "better" | "worse" | "neutral";

// A KPI card's change against an earlier figure, where more is better:
// "▲ 5" (better), "▼ 7" (worse) or "No change", with `unit` after the
// number (e.g. " pts").
export function describeChange(difference: number, unit = ""): { text: string; tone: ChangeTone } {
  if (difference === 0) return { text: "No change", tone: "neutral" };
  return difference > 0
    ? { text: `▲ ${difference}${unit}`, tone: "better" }
    : { text: `▼ ${-difference}${unit}`, tone: "worse" };
}

// A Brisbane day ("2026-12-07") moved by a number of days.
export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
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
  return values.slice(end - count, end).reduce((sum, value) => sum + value, 0);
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
