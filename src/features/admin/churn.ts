import type { ChangeTone } from "./overview";

// Stub for /feature admin-churn: replaced by the implementation.
export function describeChurnChange(churned: number, churnedWeekAgo: number): { text: string; tone: ChangeTone } {
  void churned;
  void churnedWeekAgo;
  return { text: "", tone: "neutral" };
}
