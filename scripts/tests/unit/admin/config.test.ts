// The admin centre's latency settings in src/config.ts: a target for each key
// action, and how many samples a rating needs.
import { describe, expect, it } from "vitest";
import { LATENCY_TARGETS_MS, MIN_LATENCY_SAMPLES } from "@/config";

describe("latency settings", () => {
  it("has a target for each of the four key actions, in milliseconds", () => {
    expect(LATENCY_TARGETS_MS).toEqual({
      "song-search": 1000,
      "people-search": 600,
      "preview-start": 1500,
      "page-lcp": 2500,
    });
  });

  it("needs at least 20 samples before rating", () => {
    expect(MIN_LATENCY_SAMPLES).toBe(20);
  });
});
