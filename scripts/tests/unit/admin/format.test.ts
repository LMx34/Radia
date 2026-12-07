// How the admin centre writes times and counts, and where its chart axes
// stop (src/features/admin/format.ts).
import { describe, expect, it } from "vitest";
import { describeCount, describeMs, niceTicks, niceTop } from "@/features/admin/format";

describe("describeMs", () => {
  it("writes milliseconds under a second and seconds from one", () => {
    expect(describeMs(420.4)).toBe("420ms");
    expect(describeMs(1440)).toBe("1.4s");
    expect(describeMs(12_300)).toBe("12s");
  });
  it("gives a dash when there's nothing to show", () => {
    expect(describeMs(null)).toBe("–");
    expect(describeMs(undefined)).toBe("–");
  });
});

describe("describeCount", () => {
  it("is compact only from 10,000", () => {
    expect(describeCount(1284)).toBe("1,284");
    expect(describeCount(12_900)).toBe("12.9K");
    expect(describeCount(250_000)).toBe("250K");
    expect(describeCount(999_960)).toBe("1M");
    expect(describeCount(3_420_000)).toBe("3.4M");
  });
});

describe("niceTop and niceTicks", () => {
  it("rounds the top up to a tidy value, never below the data", () => {
    for (const value of [3.3, 940, 1260, 4935, 9000, 26_000]) expect(niceTop(value)).toBeGreaterThanOrEqual(value);
    expect(niceTop(4935)).toBe(5000);
    expect(niceTop(0)).toBe(1);
  });
  it("spaces the ticks evenly on whole steps", () => {
    expect(niceTicks(4935)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(niceTicks(9000)).toEqual([0, 2500, 5000, 7500, 10_000]);
    expect(niceTicks(1260)).toEqual([0, 500, 1000, 1500, 2000]);
  });
});
