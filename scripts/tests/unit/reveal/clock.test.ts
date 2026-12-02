// When "THE PICKS ARE IN!" shows on Home, and which reveal it's for
// (src/features/reveal/clock.ts), either side of the page refreshing at zero.
import { describe, expect, it } from "vitest";
import { CELEBRATION_MS, celebratedReveal, isCelebrating } from "@/features/reveal/clock";

const WEEK = 7 * 24 * 3_600_000;
const previous = Date.parse("2026-11-29T03:00:00Z");
const next = previous + WEEK;

describe("the celebration at the reveal", () => {
  it("isn't on during the week", () => {
    expect(isCelebrating(previous + CELEBRATION_MS, next, previous)).toBe(false);
    expect(isCelebrating(next - 1, next, previous)).toBe(false);
  });

  it("starts the moment the countdown reaches zero, before the page refreshes", () => {
    expect(isCelebrating(next, next, previous)).toBe(true);
    expect(celebratedReveal(next, next, previous)).toBe(next);
  });

  it("carries on after the page refreshes (the reveal is now `previous`), then stops", () => {
    expect(isCelebrating(next + 1, next + WEEK, next)).toBe(true);
    expect(isCelebrating(next + CELEBRATION_MS - 1, next + WEEK, next)).toBe(true);
    expect(isCelebrating(next + CELEBRATION_MS, next + WEEK, next)).toBe(false);
  });

  it("celebrates the same reveal before and after the refresh", () => {
    expect(celebratedReveal(next + 5, next, previous)).toBe(next);
    expect(celebratedReveal(next + 5, next + WEEK, next)).toBe(next);
  });

  it("isn't on if the page's clock is behind the latest reveal", () => {
    expect(isCelebrating(previous - 1, next, previous)).toBe(false);
  });
});
