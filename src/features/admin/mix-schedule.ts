// The Midweek Mix page's prompt schedule: its weeks, and the pure workings the
// table, the page and the server actions share.

// Stub for /feature mix-schedule: replaced by the implementation.
export const MAX_MIX_PROMPT_LENGTH: number = 0;

export type MixScheduleWeek = { opensOn: string; opensAt: string; closesAt: string; prompt: string | null; confirmed: boolean };

export type MixScheduleStatus = "draft" | "confirmed" | "live" | "closed" | "missed";

// Stub for /feature mix-schedule: replaced by the implementation.
export function mixScheduleStatus(week: MixScheduleWeek, now: number): MixScheduleStatus {
  void week;
  void now;
  return undefined as unknown as MixScheduleStatus;
}

// Stub for /feature mix-schedule: replaced by the implementation.
export function checkMixPrompt(input: unknown): { ok: true; prompt: string } | { ok: false; error: string } {
  void input;
  return { ok: false, error: "" };
}

// Stub for /feature mix-schedule: replaced by the implementation.
export function describeMixMoment(iso: string): string {
  void iso;
  return "";
}

// Stub for /feature mix-schedule: replaced by the implementation.
export function mixScheduleWarnings(weeks: readonly MixScheduleWeek[], now: number): string[] {
  void weeks;
  void now;
  return [];
}
