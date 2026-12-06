// Works out when a weekly event (like the reveal) last happened and when it
// next happens, in any time zone, including ones with daylight saving.
// Plain date maths with no imports, so it can run anywhere.

export type WeeklyTime = {
  day: string; // e.g. "Sunday"
  time: string; // 24-hour "HH:MM", e.g. "13:00"
  timeZone: string; // e.g. "Australia/Brisbane"
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// The latest occurrence at or before `now`, and the first one after it.
export function weeklyTimesAround(
  now: number,
  schedule: WeeklyTime,
): { previous: number; next: number } {
  const { weekday, hour, minute } = parseSchedule(schedule);
  const { timeZone } = schedule;

  // Find this week's occurrence using the local calendar, then step back a
  // week if it hasn't happened yet.
  const today = new Date(wallClock(now, timeZone));
  const daysSince = (today.getUTCDay() - weekday + 7) % 7;
  let wall = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - daysSince,
    hour,
    minute,
  );
  if (instantAt(wall, timeZone) > now) wall -= WEEK_MS;

  return { previous: instantAt(wall, timeZone), next: instantAt(wall + WEEK_MS, timeZone) };
}

// A moment written for people, in the given time zone: "Sunday 29 November, 1pm"
// or "Thursday 26 November, 3:45pm".
export function describeTime(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((piece) => piece.type === type)?.value ?? "";
  const minute = part("minute");
  const period = part("dayPeriod").toLowerCase().replace(/[^a-z]/g, "");
  const clock = `${part("hour")}${minute === "00" ? "" : `:${minute}`}${period}`;
  return `${part("weekday")} ${part("day")} ${part("month")}, ${clock}`;
}

// A short date, in the given time zone: "29 Nov" (months always three
// letters, so September is "Sep", not "Sept"). Part of the Feed's label, and
// for short dates such as past picks on profiles.
export function describeShortDate(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((piece) => piece.type === type)?.value ?? "";
  return `${part("day")} ${part("month").slice(0, 3)}`;
}

// A short moment, in the given time zone: "Sun 29 Nov · 1:00 pm". For the
// Feed's label (shown in capitals).
export function describeShortTime(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((piece) => piece.type === type)?.value ?? "";
  const period = part("dayPeriod").toLowerCase().replace(/[^a-z]/g, "");
  return `${part("weekday")} ${describeShortDate(instant, timeZone)} · ${part("hour")}:${part("minute")} ${period}`;
}

// Just the time of day, in the given time zone: "1pm" or "3:45pm".
export function describeClock(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((piece) => piece.type === type)?.value ?? "";
  const minute = part("minute");
  const period = part("dayPeriod").toLowerCase().replace(/[^a-z]/g, "");
  return `${part("hour")}${minute === "00" ? "" : `:${minute}`}${period}`;
}

// The day of the week and time of day: "Sunday 10am".
export function describeWeekdayClock(instant: number, timeZone: string): string {
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(instant);
  return `${weekday} ${describeClock(instant, timeZone)}`;
}

// How long ago something happened, for comments: "just now", "5m", "2h",
// "3d", then the date ("12 Nov") once it's a week or more.
export function describeAgo(then: number, now: number, timeZone: string): string {
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(then);
}

// The whole days left until `next`, for the line above the stereo's
// countdown: "3 days", "1 day", or "today" once it's on the same date as
// `next` in the given time zone. Less than a day away but on the day before
// (Saturday evening, for a Sunday lunchtime reveal) is "0 days", since the
// reveal isn't today. Seconds are rounded up, as the countdown's are.
export function describeDaysLeft(now: number, next: number, timeZone: string): string {
  const days = Math.floor(Math.max(0, Math.ceil((next - now) / 1000)) / 86_400);
  if (days === 0 && sameDate(now, next, timeZone)) return "today";
  return days === 1 ? "1 day" : `${days} days`;
}

// Whether two moments fall on the same calendar date in `timeZone`.
function sameDate(a: number, b: number, timeZone: string): boolean {
  const DAY_MS = 24 * 60 * 60 * 1000;
  return Math.floor(wallClock(a, timeZone) / DAY_MS) === Math.floor(wallClock(b, timeZone) / DAY_MS);
}

// A month and year for people, e.g. "November 2026".
export function describeMonth(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone }).format(
    instant,
  );
}

function parseSchedule({ day, time, timeZone }: WeeklyTime) {
  const weekday = DAYS.indexOf(day.trim().toLowerCase());
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hour = Number(match?.[1]);
  const minute = Number(match?.[2]);
  if (weekday === -1 || !match || hour > 23 || minute > 59) {
    throw new Error(`The reveal schedule "${day} ${time}" isn't valid.`);
  }
  formatterFor(timeZone); // throws if the time zone name is unknown
  return { weekday, hour, minute };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

// What a clock on the wall in `timeZone` shows at `instant`, written as if it
// were a UTC time. Brisbane at 03:00 UTC gives 13:00 "UTC".
function wallClock(instant: number, timeZone: string): number {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(instant)) {
    parts[type] = Number(value);
  }
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

// The moment a wall clock in `timeZone` shows `wall` (the reverse of
// wallClock). The second pass corrects for daylight saving changes.
function instantAt(wall: number, timeZone: string): number {
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return wall - (wallClock(guess, timeZone) - guess);
}
