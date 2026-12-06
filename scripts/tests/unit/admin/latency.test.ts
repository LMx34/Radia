// Rating how fast a key action feels (src/features/admin/latency.ts):
// excellent when p99 is within the target, good when p95 is, okay when p90
// is, otherwise bad; and "no-data" when there aren't enough samples. The
// overall rating is the worst of them, leaving out "no-data".
import { describe, expect, it } from "vitest";
import { overallRating, rateLatency } from "@/features/admin/latency";

const TARGET = 1000;
const summary = (changes: Partial<{ samples: number; p90: number | null; p95: number | null; p99: number | null }> = {}) => ({
  samples: 100,
  p90: 400,
  p95: 600,
  p99: 800,
  ...changes,
});

describe("rateLatency", () => {
  it("rates excellent when p99 is within the target", () => {
    expect(rateLatency(summary({ p90: 300, p95: 500, p99: 900 }), TARGET)).toBe("excellent");
  });

  it("counts a p99 exactly equal to the target as within it", () => {
    expect(rateLatency(summary({ p90: 1000, p95: 1000, p99: 1000 }), TARGET)).toBe("excellent");
  });

  it("rates good when p99 is over the target but p95 is within it", () => {
    expect(rateLatency(summary({ p90: 700, p95: 1000, p99: 1001 }), TARGET)).toBe("good");
    expect(rateLatency(summary({ p90: 700, p95: 800, p99: 5000 }), TARGET)).toBe("good");
  });

  it("rates okay when p95 is over the target but p90 is within it", () => {
    expect(rateLatency(summary({ p90: 1000, p95: 1001, p99: 1200 }), TARGET)).toBe("okay");
    expect(rateLatency(summary({ p90: 200, p95: 3000, p99: 9000 }), TARGET)).toBe("okay");
  });

  it("rates bad when even p90 is over the target", () => {
    expect(rateLatency(summary({ p90: 1001, p95: 1500, p99: 2000 }), TARGET)).toBe("bad");
  });

  it("uses the target it's given", () => {
    const timings = summary({ p90: 500, p95: 700, p99: 1400 });
    expect(rateLatency(timings, 1500)).toBe("excellent");
    expect(rateLatency(timings, 700)).toBe("good");
    expect(rateLatency(timings, 600)).toBe("okay");
    expect(rateLatency(timings, 499)).toBe("bad");
  });

  it("rates exactly 20 samples, but says no-data for 19", () => {
    expect(rateLatency(summary({ samples: 20 }), TARGET)).toBe("excellent");
    expect(rateLatency(summary({ samples: 19 }), TARGET)).toBe("no-data");
    expect(rateLatency(summary({ samples: 0 }), TARGET)).toBe("no-data");
  });

  it("says no-data below 20 samples however slow they were", () => {
    expect(rateLatency(summary({ samples: 20, p90: 5000, p95: 6000, p99: 7000 }), TARGET)).toBe("bad");
    expect(rateLatency(summary({ samples: 19, p90: 5000, p95: 6000, p99: 7000 }), TARGET)).toBe("no-data");
  });

  it("says no-data when p99 is missing", () => {
    expect(rateLatency(summary({ p99: 900 }), TARGET)).toBe("excellent");
    expect(rateLatency(summary({ p99: null }), TARGET)).toBe("no-data");
  });

  it("says no-data when p99 is over the target and p95 is missing", () => {
    expect(rateLatency(summary({ p95: 900, p99: 2000 }), TARGET)).toBe("good");
    expect(rateLatency(summary({ p95: null, p99: 2000 }), TARGET)).toBe("no-data");
  });

  it("says no-data when p99 and p95 are over the target and p90 is missing", () => {
    expect(rateLatency(summary({ p90: 900, p95: 1500, p99: 2000 }), TARGET)).toBe("okay");
    expect(rateLatency(summary({ p90: null, p95: 1500, p99: 2000 }), TARGET)).toBe("no-data");
  });

  it("says no-data when every percentile is missing", () => {
    expect(rateLatency({ samples: 50, p90: 100, p95: 100, p99: 100 }, TARGET)).toBe("excellent");
    expect(rateLatency({ samples: 50, p90: null, p95: null, p99: null }, TARGET)).toBe("no-data");
  });
});

describe("overallRating", () => {
  it("gives the worst of the ratings", () => {
    expect(overallRating(["excellent", "good", "okay"])).toBe("okay");
    expect(overallRating(["good", "bad", "excellent"])).toBe("bad");
    expect(overallRating(["good", "excellent"])).toBe("good");
    expect(overallRating(["excellent", "excellent"])).toBe("excellent");
    expect(overallRating(["okay"])).toBe("okay");
  });

  it("leaves out no-data", () => {
    expect(overallRating(["excellent", "no-data", "okay"])).toBe("okay");
    expect(overallRating(["no-data", "good"])).toBe("good");
    expect(overallRating(["no-data", "excellent", "no-data"])).toBe("excellent");
  });

  it("says no-data when there's nothing to compare", () => {
    expect(overallRating(["no-data", "bad"])).toBe("bad");
    expect(overallRating([])).toBe("no-data");
    expect(overallRating(["no-data"])).toBe("no-data");
    expect(overallRating(["no-data", "no-data"])).toBe("no-data");
  });
});
