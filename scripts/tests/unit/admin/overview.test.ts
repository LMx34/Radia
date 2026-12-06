// The Overview page's "Picked this week" figure (src/features/admin/overview.ts):
// pickPercent gives a whole-number percentage, or null when nobody is
// eligible (the page shows "–").
import { describe, expect, it } from "vitest";
import { pickPercent } from "@/features/admin/overview";

describe("pickPercent", () => {
  it("gives the percentage of eligible accounts that picked", () => {
    expect(pickPercent(8, 20)).toBe(40);
    expect(pickPercent(3, 3)).toBe(100);
    expect(pickPercent(0, 5)).toBe(0);
  });

  it("rounds to a whole number", () => {
    expect(pickPercent(1, 3)).toBe(33);
    expect(pickPercent(2, 3)).toBe(67);
    expect(pickPercent(1, 6)).toBe(17);
    expect(pickPercent(5, 6)).toBe(83);
  });

  it("gives null when nobody is eligible, but 0% when nobody has picked", () => {
    expect(pickPercent(0, 5)).toBe(0);
    expect(pickPercent(0, 0)).toBeNull();
  });
});
