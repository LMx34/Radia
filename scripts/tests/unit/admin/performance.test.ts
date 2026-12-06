// The Performance page's helpers (src/features/admin/performance.ts): the
// period kept in the address, the failure rate, the SVG path for one line of
// the trend chart, and the four areas the page has a section for.
import { describe, expect, it } from "vitest";
import { LATENCY_TARGETS_MS } from "@/config";
import { PERFORMANCE_AREAS, failureRate, linePath, parsePerformancePeriod } from "@/features/admin/performance";

describe("parsePerformancePeriod", () => {
  it("keeps 30 and 90 days", () => {
    expect(parsePerformancePeriod("30")).toBe(30);
    expect(parsePerformancePeriod("90")).toBe(90);
  });

  it("means 7 days when the period is 7 or missing", () => {
    expect(parsePerformancePeriod("7")).toBe(7);
    expect(parsePerformancePeriod(undefined)).toBe(7);
  });

  it("means 7 days for anything else, including a period given twice", () => {
    expect(parsePerformancePeriod("14")).toBe(7);
    expect(parsePerformancePeriod(["30", "90"])).toBe(7);
    expect(parsePerformancePeriod("")).toBe(7);
    expect(parsePerformancePeriod("30 ")).toBe(7);
  });
});

describe("failureRate", () => {
  it("gives null when there were no attempts at all", () => {
    expect(failureRate(0, 0)).toBeNull();
  });

  it("gives failures as a percentage of all attempts", () => {
    expect(failureRate(9, 1)).toBe(10);
    expect(failureRate(0, 4)).toBe(100);
  });

  it("gives 0 when every attempt succeeded", () => {
    expect(failureRate(5, 0)).toBe(0);
  });

  it("rounds to one decimal place", () => {
    expect(failureRate(2, 1)).toBe(33.3);
    expect(failureRate(1, 2)).toBe(66.7);
  });
});

// Reads an SVG path made of M and L commands into its segments (one per M),
// each a list of [x, y] points, so the checks don't depend on how the numbers
// are spaced or separated. Anything else in the path fails the test.
function segmentsOf(path: string): [number, number][][] {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const leftOver = path.replace(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g, "").replace(/[\s,]/g, "");
  expect(leftOver, `unexpected characters in ${JSON.stringify(path)}`).toBe("");
  const segments: [number, number][][] = [];
  let numbers: number[] = [];
  const flush = () => {
    expect(numbers.length % 2, `an odd number of coordinates in ${JSON.stringify(path)}`).toBe(0);
    for (let i = 0; i < numbers.length; i += 2) segments.at(-1)?.push([numbers[i], numbers[i + 1]]);
    numbers = [];
  };
  for (const token of tokens) {
    if (token === "M") {
      flush();
      segments.push([]);
    } else if (token === "L") {
      flush();
      expect(segments.length, `an L before any M in ${JSON.stringify(path)}`).toBeGreaterThan(0);
    } else if (/[A-Za-z]/.test(token)) {
      expect.fail(`only M and L are expected, got ${token} in ${JSON.stringify(path)}`);
    } else {
      expect(segments.length, `a number before any M in ${JSON.stringify(path)}`).toBeGreaterThan(0);
      numbers.push(Number(token));
    }
  }
  flush();
  return segments;
}

function expectPoints(actual: [number, number][][], expected: [number, number][][]) {
  expect(actual.map((segment) => segment.length)).toEqual(expected.map((segment) => segment.length));
  expected.forEach((segment, s) =>
    segment.forEach(([x, y], p) => {
      expect(actual[s][p][0]).toBeCloseTo(x, 3);
      expect(actual[s][p][1]).toBeCloseTo(y, 3);
    }),
  );
}

// linePath's answer, checked to be a string before anything reads it.
function draw(values: readonly (number | null)[], top: number, width: number, height: number): string {
  const path: unknown = linePath(values, top, width, height);
  expect(typeof path).toBe("string");
  return path as string;
}

describe("linePath", () => {
  it("gives an empty path when every value is missing", () => {
    expect(linePath([null, null], 100, 200, 50)).toBe("");
  });

  it("spaces the values evenly across the width, with 0 at the bottom and top at the top", () => {
    const path = draw([0, 50, 100], 100, 200, 100);
    expect(path.trim().startsWith("M")).toBe(true);
    expectPoints(segmentsOf(path), [[[0, 100], [100, 50], [200, 0]]]);
  });

  it("gives a single M point for a single value", () => {
    const path = draw([5], 10, 100, 40);
    const segments = segmentsOf(path);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toHaveLength(1);
    expect(path).not.toMatch(/L/);
    expect(segments[0][0][1]).toBeCloseTo(20, 3);
    expect(segments[0][0][0]).toBeGreaterThanOrEqual(0);
    expect(segments[0][0][0]).toBeLessThanOrEqual(100);
  });

  it("starts a new segment after a missing value, leaving a gap rather than dropping to zero", () => {
    const path = draw([1, null, 3, 4], 4, 300, 80);
    expect((path.match(/M/g) ?? []).length).toBe(2);
    expectPoints(segmentsOf(path), [[[0, 60]], [[200, 20], [300, 0]]]);
  });

  it("starts with M at the first value present when the line begins with missing values", () => {
    const path = draw([null, 2, 4], 4, 100, 40);
    expect(path.trim().startsWith("M")).toBe(true);
    expectPoints(segmentsOf(path), [[[50, 20], [100, 0]]]);
  });

  it("draws a value above top above the chart's top edge rather than clamping it", () => {
    const path = draw([0, 200], 100, 100, 50);
    expectPoints(segmentsOf(path), [[[0, 50], [100, -50]]]);
  });
});

describe("PERFORMANCE_AREAS", () => {
  it("has the four areas Ben named, in order: song search, previews, friend search and page loads", () => {
    expect(PERFORMANCE_AREAS.map((area) => area.title)).toEqual(["Song search", "Previews", "Friend search", "Page loads"]);
  });

  it("gives each area its key kind, server kind, extra kinds and breakdown kind", () => {
    expect(
      PERFORMANCE_AREAS.map((area) => ({
        kind: area.kind,
        serverKind: area.serverKind ?? null,
        extraKinds: area.extraKinds ?? [],
        breakdownKind: area.breakdownKind ?? null,
      })),
    ).toEqual([
      { kind: "song-search", serverKind: "song-search-server", extraKinds: [], breakdownKind: null },
      { kind: "preview-start", serverKind: "deezer-preview-server", extraKinds: [], breakdownKind: "preview-start" },
      { kind: "people-search", serverKind: "people-search-server", extraKinds: [], breakdownKind: null },
      { kind: "page-lcp", serverKind: null, extraKinds: ["page-ttfb", "page-fcp"], breakdownKind: "page-lcp" },
    ]);
  });

  it("gives each area its own id, and a key kind that has a latency target", () => {
    const ids = PERFORMANCE_AREAS.map((area) => area.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
    expect(PERFORMANCE_AREAS.map((area) => area.kind in LATENCY_TARGETS_MS)).toEqual([true, true, true, true]);
  });
});
