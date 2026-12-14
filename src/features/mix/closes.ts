// When the Midweek Mix stops taking answers, in Brisbane time, and "Closed"
// from its closing time on (or when there's no time). Two ways of saying it:
//   - closesLabel, short, for the line above the rack: "Closes Thu 11:59pm"
//     (a test prompt shows its own time, such as "Closes Sat 2:23pm");
//   - deadlineLabel, spelt out on the pinned prompt so nobody misses the
//     deadline (Lewis, 15 December 2026): "Submissions close Thursday night
//     11:59pm", with "night" from 6pm ("Submissions close Saturday 2:23pm").
//     It's null once closed, so the card picks its look from that, never
//     from the wording.
const TIME_ZONE = "Australia/Brisbane";

const SHORT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
});
const LONG = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "long",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
});
const HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "numeric", hourCycle: "h23" });

const NIGHT_FROM = 18; // 6pm

// The closing time, or null once it has passed (or if there isn't one).
function stillOpen(closesAt: string | null, now: number): number | null {
  const closes = closesAt ? Date.parse(closesAt) : NaN;
  return Number.isNaN(closes) || now >= closes ? null : closes;
}

// "Thu" (or "Thursday") and "11:59pm".
function dayAndTime(closes: number, format: Intl.DateTimeFormat) {
  const parts = format.formatToParts(closes);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((piece) => piece.type === type)?.value ?? "";
  const period = part("dayPeriod").toLowerCase().replace(/[^a-z]/g, "");
  return { day: part("weekday"), time: `${part("hour")}:${part("minute")}${period}` };
}

export function closesLabel(closesAt: string | null, now: number): string {
  const closes = stillOpen(closesAt, now);
  if (closes === null) return "Closed";
  const { day, time } = dayAndTime(closes, SHORT);
  return `Closes ${day} ${time}`;
}

export function deadlineLabel(closesAt: string | null, now: number): string | null {
  const closes = stillOpen(closesAt, now);
  if (closes === null) return null;
  const { day, time } = dayAndTime(closes, LONG);
  const night = Number(HOUR.format(closes)) >= NIGHT_FROM ? " night" : "";
  return `Submissions close ${day}${night} ${time}`;
}
