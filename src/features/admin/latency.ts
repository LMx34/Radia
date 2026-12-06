import { MIN_LATENCY_SAMPLES } from "@/config";

// How fast a key action feels, from its timings' percentiles and its target
// (LATENCY_TARGETS_MS in src/config.ts).
export type LatencyRating = "excellent" | "good" | "okay" | "bad" | "no-data";

type Percentiles = { samples: number; p90: number | null; p95: number | null; p99: number | null };

// Excellent if p99 is within the target, good if p95 is, okay if p90 is,
// otherwise bad. Too few samples, or a percentile it needs missing: no-data.
export function rateLatency({ samples, p90, p95, p99 }: Percentiles, targetMs: number): LatencyRating {
  if (samples < MIN_LATENCY_SAMPLES) return "no-data";
  for (const [percentile, rating] of [
    [p99, "excellent"],
    [p95, "good"],
    [p90, "okay"],
  ] as const) {
    if (percentile === null) return "no-data";
    if (percentile <= targetMs) return rating;
  }
  return "bad";
}

const WORST_FIRST: LatencyRating[] = ["bad", "okay", "good", "excellent"];

// The worst of the ratings, leaving out no-data (no-data if nothing's left).
export function overallRating(ratings: LatencyRating[]): LatencyRating {
  return WORST_FIRST.find((rating) => ratings.includes(rating)) ?? "no-data";
}
