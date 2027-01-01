import "server-only";
import type { MixScheduleWeek } from "../mix-schedule";

// Stub for /feature mix-schedule: replaced by the implementation.
export async function loadMixSchedule(): Promise<MixScheduleWeek[]> {
  return [];
}
