import type { TimingKind } from "@/features/analytics/timings";

// The admin centre's Performance page: the period it covers, its four areas,
// and the small sums behind its figures.

export type PerformancePeriod = 7 | 30 | 90;

// The period in the address (?period=7|30|90); anything else means 7 days.
export function parsePerformancePeriod(value: string | string[] | undefined): PerformancePeriod {
  return value === "30" ? 30 : value === "90" ? 90 : 7;
}

// Failures as a percentage of all attempts, to one decimal place, or null
// when there were none.
export function failureRate(samples: number, failures: number): number | null {
  const attempts = samples + failures;
  if (attempts <= 0) return null;
  return Math.round((failures / attempts) * 1000) / 10;
}

export type PerformanceArea = {
  id: string;
  title: string;
  kind: TimingKind; // the key action: what people wait for
  serverKind?: TimingKind; // the server's part of it
  extraKinds?: readonly TimingKind[]; // shown alongside
  breakdownKind?: TimingKind; // broken down by its detail (provider or page)
};

export const PERFORMANCE_AREAS: readonly PerformanceArea[] = [
  { id: "song-search", title: "Song search", kind: "song-search", serverKind: "song-search-server" },
  {
    id: "previews",
    title: "Previews",
    kind: "preview-start",
    serverKind: "deezer-preview-server",
    breakdownKind: "preview-start",
  },
  { id: "friend-search", title: "Friend search", kind: "people-search", serverKind: "people-search-server" },
  {
    id: "page-loads",
    title: "Page loads",
    kind: "page-lcp",
    extraKinds: ["page-ttfb", "page-fcp"],
    breakdownKind: "page-lcp",
  },
];
