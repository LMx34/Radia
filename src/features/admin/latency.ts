// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export type LatencyRating = "excellent" | "good" | "okay" | "bad" | "no-data";

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export function rateLatency(
  summary: { samples: number; p90: number | null; p95: number | null; p99: number | null },
  targetMs: number,
): LatencyRating {
  void summary;
  void targetMs;
  return "no-data";
}

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export function overallRating(ratings: LatencyRating[]): LatencyRating {
  void ratings;
  return "no-data";
}
