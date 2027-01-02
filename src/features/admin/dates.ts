import { REVEAL_SCHEDULE } from "@/config";

// The admin centre counts in Brisbane days, written "2026-12-06". Pure, so
// both the server and the browser use these.

export const ZONE = REVEAL_SCHEDULE.timeZone;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS; // exact: Brisbane has no daylight saving

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });

// The Brisbane day a moment falls on.
export function brisbaneDay(instant: number): string {
  return DAY.format(instant);
}

// Midnight at the start of a Brisbane day. Brisbane is always UTC+10 (no
// daylight saving), as the database's own day windows assume too.
export function startOfDay(day: string): number {
  return Date.parse(`${day}T00:00:00+10:00`);
}

// Whether it's a day that exists, written like one.
export function isDay(text: string): boolean {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

// A day moved by a number of days (negative for earlier).
export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
