// When the Midweek Mix stops taking answers, for the pinned prompt:
// "Closes Thu 11:59pm" in Brisbane time while it's open (a test prompt shows
// its own time, such as "Closes Sat 2:23pm"), and "Closed" from its closing
// time on, or when there's no time.
const TIME_ZONE = "Australia/Brisbane";

const FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
});

export function closesLabel(closesAt: string | null, now: number): string {
  const closes = closesAt ? Date.parse(closesAt) : NaN;
  if (Number.isNaN(closes) || now >= closes) return "Closed";
  const parts = FORMAT.formatToParts(closes);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((piece) => piece.type === type)?.value ?? "";
  const period = part("dayPeriod").toLowerCase().replace(/[^a-z]/g, "");
  return `Closes ${part("weekday")} ${part("hour")}:${part("minute")}${period}`;
}
