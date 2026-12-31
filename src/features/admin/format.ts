import { ZONE } from "./dates";
import { NOTHING, orNothing } from "./numbers";

// How the admin centre writes times, days and counts. Pure, so both the
// server pages and the charts in the browser use them.

// A duration: "420ms", "1.4s", "12s"; "–" when there's nothing to show.
export function describeMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return NOTHING;
  const rounded = Math.round(value);
  return rounded >= 1000 ? `${(rounded / 1000).toFixed(rounded >= 10_000 ? 0 : 1)}s` : `${rounded}ms`;
}

// A Brisbane day ("2026-12-06") as "6 Dec", or "Sun 6 Dec" with the weekday.
export function describeDay(day: string, withWeekday = false): string {
  if (!day) return "";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: withWeekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(Date.parse(`${day}T00:00:00Z`));
}

// A reveal (or any moment) as its day, "13 Dec", in the reveal's time zone.
const REVEAL_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: ZONE });
export function describeRevealDay(instant: number): string {
  return REVEAL_DAY.format(instant);
}

// A count, compact once it's large: 940, 1,284, 12.9K, 3.4M. Built by hand
// rather than with Intl's compact notation, whose "k"/"K" differs between
// Node versions.
const WHOLE = new Intl.NumberFormat("en-GB");
const ONE_DECIMAL = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
export function describeCount(value: number): string {
  if (value >= 999_950) return `${ONE_DECIMAL.format(value / 1_000_000)}M`;
  if (value >= 10_000) return `${ONE_DECIMAL.format(value / 1_000)}K`;
  return WHOLE.format(value);
}

// To two decimal places at most, e.g. views per answer; "–" for none.
const TWO_DECIMALS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
export function describeDecimal(value: number | null): string {
  return orNothing(value, (number) => TWO_DECIMALS.format(number));
}

// The chart series colours (the admin-series-* tokens in globals.css), in
// their fixed order. Kept here, outside the charts' "use client" module, so
// server pages can pass them to the charts as plain strings.
export const SERIES = {
  blue: "var(--color-admin-series-1)",
  orange: "var(--color-admin-series-2)",
  aqua: "var(--color-admin-series-3)",
  purple: "var(--color-admin-series-4)",
} as const;

// The two percentiles the latency charts draw, named and coloured alike.
export const P50_P95 = [
  { key: "p50", label: "p50 (typical)", color: SERIES.blue },
  { key: "p95", label: "p95 (slow but common)", color: SERIES.orange },
] as const;

// A round number at or above `value`, for the top of a chart's axis, so its
// ticks fall on tidy values (e.g. 0, 2.5s, 5s, 7.5s, 10s).
export function niceTop(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 4, 5, 10].find((multiple) => multiple * magnitude >= value) ?? 10) * magnitude;
}

// Evenly spaced ticks from 0 to `niceTop(value)`: quarters, or fifths when
// the top is a 2.5 or a 5 (0, 1s, 2s, 3s, 4s, 5s rather than 1.25s steps).
export function niceTicks(value: number): number[] {
  const top = niceTop(value);
  const lead = top / 10 ** Math.floor(Math.log10(top));
  const parts = lead === 2.5 || lead === 5 ? 5 : 4;
  return Array.from({ length: parts + 1 }, (_, index) => (top * index) / parts);
}
