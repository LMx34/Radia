// The "Churned" card's change (src/features/admin/churn.ts):
// describeChurnChange(churned, churnedWeekAgo) compares the churned count with
// a week earlier, where fewer churned is better: "▲ N" (worse), "▼ N"
// (better) or "No change" (neutral).
import { describe, expect, it } from "vitest";
import { describeChurnChange } from "@/features/admin/churn";

describe("describeChurnChange", () => {
  it("shows more churned than a week ago as ▲ N, for the worse", () => {
    expect(describeChurnChange(5, 3)).toEqual({ text: "▲ 2", tone: "worse" });
    expect(describeChurnChange(1, 0)).toEqual({ text: "▲ 1", tone: "worse" });
    expect(describeChurnChange(40, 28)).toEqual({ text: "▲ 12", tone: "worse" });
  });

  it("shows fewer churned than a week ago as ▼ N, for the better", () => {
    expect(describeChurnChange(3, 5)).toEqual({ text: "▼ 2", tone: "better" });
    expect(describeChurnChange(0, 1)).toEqual({ text: "▼ 1", tone: "better" });
    expect(describeChurnChange(28, 40)).toEqual({ text: "▼ 12", tone: "better" });
  });

  it("says No change, in neutral, when the count is the same as a week ago", () => {
    expect(describeChurnChange(4, 4)).toEqual({ text: "No change", tone: "neutral" });
    expect(describeChurnChange(0, 0)).toEqual({ text: "No change", tone: "neutral" });
  });
});
