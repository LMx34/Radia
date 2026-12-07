// The Performance page's helpers (src/features/admin/performance.ts): the
// period kept in the address, the failure rate, and the four areas the page
// has a section for.
import { describe, expect, it } from "vitest";
import { LATENCY_TARGETS_MS } from "@/config";
import { PERFORMANCE_AREAS, failureRate, parsePerformancePeriod } from "@/features/admin/performance";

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
