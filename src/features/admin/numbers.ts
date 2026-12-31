// The small sums and stand-ins the admin centre's pages share. Pure, so both
// the server pages and the browser's components use them.

// Shown where there's nothing to measure, or it wasn't recorded.
export const NOTHING = "–";

// A number as `show` writes it, or "–" when there isn't one.
export function orNothing<T>(value: T | null, show: (value: T) => string): string {
  return value === null ? NOTHING : show(value);
}

// `part` as a percentage of `whole`, not rounded. Null when there's nothing
// to divide by, or either wasn't recorded.
export function shareOf(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || whole <= 0) return null;
  return (part / whole) * 100;
}

// The same as a whole number.
export function percentOf(part: number | null, whole: number | null): number | null {
  const share = shareOf(part, whole);
  return share === null ? null : Math.round(share);
}

// A percentage as "42%", or "–". It writes the number as given, so round it first.
export function describePercent(percent: number | null): string {
  return orNothing(percent, (value) => `${value}%`);
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
