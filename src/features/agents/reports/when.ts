import { REVEAL_SCHEDULE } from "@/config";
import { brisbaneDay, DAY_MS } from "@/features/admin/dates";
import { weeklyTimesAround } from "@/features/reveal/weekly-time";

// The reveal a weekly report would be for now, and whether it can be written
// yet: once it's 24 hours old. Pure.
export function latestReportable(now: number): { revealAt: number; revealDate: string; ready: boolean } {
  const { previous } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  return { revealAt: previous, revealDate: brisbaneDay(previous), ready: now - previous >= DAY_MS };
}
