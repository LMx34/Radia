// The Overview cards' comparison periods (src/features/admin/overview.ts):
// sums over a stretch of complete days, new accounts in a stretch of days, and the
// running total of accounts for the Total users sparkline.
import { describe, expect, it } from "vitest";
import { countBetween, runningTotals, shiftDay, sumWindow } from "@/features/admin/overview";

describe("shiftDay", () => {
  it("moves across month and year ends", () => {
    expect(shiftDay("2026-12-07", -7)).toBe("2026-11-30");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("sumWindow", () => {
  const days = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 99];
  it("adds the complete days, leaving out today", () => {
    expect(sumWindow(days, 1, 7)).toBe(9 + 10 + 11 + 12 + 13 + 14 + 15);
    expect(sumWindow(days, 8, 7)).toBe(2 + 3 + 4 + 5 + 6 + 7 + 8);
  });
  it("gives null when there aren't enough days", () => {
    expect(sumWindow([1, 2, 3], 1, 7)).toBeNull();
  });
});

describe("countBetween", () => {
  it("counts days in the stretch, both ends included", () => {
    const days = ["2026-11-30", "2026-12-01", "2026-12-01", "2026-12-07", "2026-12-08"];
    expect(countBetween(days, "2026-12-01", "2026-12-07")).toBe(3);
    expect(countBetween([], "2026-12-01", "2026-12-07")).toBe(0);
  });
});

describe("runningTotals", () => {
  it("counts the accounts that existed by the end of each day", () => {
    const joined = ["2026-12-03", "2026-11-01", "2026-12-01", "2026-12-03"];
    expect(runningTotals(joined, ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"])).toEqual([1, 2, 2, 4]);
  });
});
