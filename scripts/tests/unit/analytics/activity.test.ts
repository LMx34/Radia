// How often an open app reports activity (src/features/analytics/activity.ts):
// when a page first loads and when the app comes back into view, but never
// more than once every 5 minutes.
import { describe, expect, it } from "vitest";
import { ACTIVITY_INTERVAL_MS, shouldReportActivity } from "@/features/analytics/activity";

const NOW = Date.parse("2026-12-06T02:00:00Z");

describe("shouldReportActivity", () => {
  it("reports when nothing has been sent yet", () => {
    expect(shouldReportActivity(null, NOW)).toBe(true);
  });

  it("doesn't report again within 5 minutes, then does at exactly 5 minutes", () => {
    expect(ACTIVITY_INTERVAL_MS).toBe(300_000);
    expect(shouldReportActivity(NOW, NOW)).toBe(false);
    expect(shouldReportActivity(NOW - 60_000, NOW)).toBe(false);
    expect(shouldReportActivity(NOW - 299_999, NOW)).toBe(false);
    expect(shouldReportActivity(NOW - 300_000, NOW)).toBe(true);
  });

  it("reports when more than 5 minutes have passed", () => {
    expect(shouldReportActivity(NOW - 300_001, NOW)).toBe(true);
    expect(shouldReportActivity(NOW - 3 * 60 * 60 * 1000, NOW)).toBe(true);
  });
});
