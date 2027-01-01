import { characterCount } from "@/lib/text-length";
import { ZONE } from "./dates";
import { describeMixDate } from "./mix";

// The Midweek Mix page's prompt schedule: its weeks, and the pure workings the
// table, the page and the server actions share.

// The database refuses anything longer too.
export const MAX_MIX_PROMPT_LENGTH = 200;

// One week of the schedule, from admin_mix_schedule(). `prompt` is null when
// nobody has written one yet, which counts as an empty draft.
export type MixScheduleWeek = {
  opensOn: string; // its Tuesday, "2027-01-12"
  opensAt: string; // ISO
  closesAt: string; // ISO
  prompt: string | null;
  confirmed: boolean;
};

// Only a confirmed prompt is ever released. A draft can still be confirmed
// until its week closes, then it's "missed".
export type MixScheduleStatus = "draft" | "confirmed" | "live" | "closed" | "missed";

export function mixScheduleStatus(week: MixScheduleWeek, now: number): MixScheduleStatus {
  const closed = now >= Date.parse(week.closesAt);
  if (!week.confirmed) return closed ? "missed" : "draft";
  if (closed) return "closed";
  return hasOpened(week, now) ? "live" : "confirmed";
}

// Whether a week's opening time has passed, so confirming it opens it at once.
export function hasOpened(week: MixScheduleWeek, now: number): boolean {
  return now >= Date.parse(week.opensAt);
}

// A prompt's words, trimmed and on one line, or why they can't be used. Blank
// words are fine here: saving them clears a week's draft.
export function checkMixPrompt(input: unknown): { ok: true; prompt: string } | { ok: false; error: string } {
  if (typeof input !== "string") return { ok: false, error: "That prompt couldn’t be read. Please try again." };
  const prompt = input.replace(/\r\n|\r|\n/g, " ").trim();
  const length = characterCount(prompt);
  if (length > MAX_MIX_PROMPT_LENGTH) {
    return { ok: false, error: `A prompt can be up to ${MAX_MIX_PROMPT_LENGTH} characters. This one is ${length}.` };
  }
  return { ok: true, prompt };
}

const MOMENT = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h23",
});

// A moment as "Tue 5 Jan, 12:00 am", Brisbane time. Put together by hand, as
// versions of Node and browsers differ on the commas and on midnight.
export function describeMixMoment(iso: string): string {
  const parts = Object.fromEntries(MOMENT.formatToParts(Date.parse(iso)).map(({ type, value }) => [type, value]));
  const hour = Number(parts.hour);
  return `${parts.weekday} ${parts.day} ${parts.month}, ${hour % 12 || 12}:${parts.minute} ${hour < 12 ? "am" : "pm"}`;
}

// What needs attention, for the top of the page: this week's mix hasn't gone
// out, or next week's won't. `weeks` starts with this week.
export function mixScheduleWarnings(weeks: readonly MixScheduleWeek[], now: number): string[] {
  const [thisWeek, nextWeek] = weeks;
  const warnings: string[] = [];
  if (thisWeek && mixScheduleStatus(thisWeek, now) === "draft") {
    warnings.push("This week’s mix hasn’t been released. Confirm a prompt to open it now.");
  }
  if (nextWeek && !nextWeek.confirmed) {
    warnings.push(`Next week’s prompt isn’t confirmed. It won’t be released on ${describeMixDate(nextWeek.opensOn)} unless it is.`);
  }
  return warnings;
}
