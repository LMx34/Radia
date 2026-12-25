import { describeChange, type ChangeTone } from "./overview";

// The churn card's change against a week ago. Fewer churned is better, so
// "▲ 2" (more churned) is worse and "▼ 2" is better.
export function describeChurnChange(churned: number, churnedWeekAgo: number): { text: string; tone: ChangeTone } {
  const { text, tone } = describeChange(churned - churnedWeekAgo);
  return { text, tone: tone === "better" ? "worse" : tone === "worse" ? "better" : "neutral" };
}
