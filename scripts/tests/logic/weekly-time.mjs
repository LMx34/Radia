// Checks the date maths behind the weekly reveal (src/features/reveal/weekly-time.ts):
// normal weeks, the exact moment of a reveal, New Year, and daylight saving.
// Run it with: npm run test:time

const { weeklyTimesAround, describeTime, describeAgo, describeShortDate, describeShortTime, describeDaysLeft } = await import(
  new URL("../../../src/features/reveal/weekly-time.ts", import.meta.url).href
);

let failures = 0;
function expect(label, actual, wanted) {
  const ok = actual === wanted;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n        got    ${actual}\n        wanted ${wanted}`}`);
}
const iso = (ms) => new Date(ms).toISOString();
const t = (s) => Date.parse(s);

const brisbane = { day: "Sunday", time: "13:00", timeZone: "Australia/Brisbane" };
const cases = [
  ["Thursday afternoon", "2026-11-26T05:31:00.000Z", brisbane, "2026-11-22T03:00:00.000Z", "2026-11-29T03:00:00.000Z"],
  ["Exactly at a reveal", "2026-11-29T03:00:00.000Z", brisbane, "2026-11-29T03:00:00.000Z", "2026-12-06T03:00:00.000Z"],
  ["1 ms before a reveal", "2026-11-29T02:59:59.999Z", brisbane, "2026-11-22T03:00:00.000Z", "2026-11-29T03:00:00.000Z"],
  ["Saturday 23:59 Brisbane", "2026-11-28T13:59:00.000Z", brisbane, "2026-11-22T03:00:00.000Z", "2026-11-29T03:00:00.000Z"],
  ["Sunday 01:00 Brisbane (still Saturday in UTC)", "2026-11-28T15:00:00.000Z", brisbane, "2026-11-22T03:00:00.000Z", "2026-11-29T03:00:00.000Z"],
  ["Sunday 15:00 Brisbane (after the reveal)", "2026-11-29T05:00:00.000Z", brisbane, "2026-11-29T03:00:00.000Z", "2026-12-06T03:00:00.000Z"],
  ["New Year's Day 2027", "2026-12-31T20:00:00.000Z", brisbane, "2026-12-27T03:00:00.000Z", "2027-01-03T03:00:00.000Z"],
  ["Sydney, daylight saving starts", "2026-10-01T00:00:00.000Z", { ...brisbane, timeZone: "Australia/Sydney" }, "2026-09-27T03:00:00.000Z", "2026-10-04T02:00:00.000Z"],
  ["Sydney, daylight saving ends", "2027-04-01T00:00:00.000Z", { ...brisbane, timeZone: "Australia/Sydney" }, "2027-03-28T02:00:00.000Z", "2027-04-04T03:00:00.000Z"],
  ["London, summer time ends", "2026-10-20T00:00:00.000Z", { ...brisbane, timeZone: "Europe/London" }, "2026-10-18T12:00:00.000Z", "2026-10-25T13:00:00.000Z"],
  ["New York, Friday 18:30", "2026-11-26T12:00:00.000Z", { day: "Friday", time: "18:30", timeZone: "America/New_York" }, "2026-11-20T23:30:00.000Z", "2026-11-27T23:30:00.000Z"],
];
for (const [label, now, schedule, previous, next] of cases) {
  const result = weeklyTimesAround(t(now), schedule);
  expect(`${label}: previous`, iso(result.previous), previous);
  expect(`${label}: next`, iso(result.next), next);
}

// 20,000 random moments over two years in Brisbane: previous <= now < next,
// exactly a week apart, and always a Sunday at 13:00 local time.
const sundayOnePm = new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Brisbane", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
let bad = 0;
const start = t("2026-01-01T00:00:00Z");
for (let i = 0; i < 20000; i += 1) {
  const now = start + Math.floor(Math.random() * 2 * 365 * 24 * 3600 * 1000);
  const { previous, next } = weeklyTimesAround(now, brisbane);
  const ok =
    previous <= now && now < next && next - previous === 7 * 24 * 3600 * 1000 &&
    sundayOnePm.format(previous) === "Sunday 13:00" && sundayOnePm.format(next) === "Sunday 13:00";
  if (!ok) { bad += 1; if (bad <= 3) console.log("  bad case:", iso(now), iso(previous), iso(next)); }
}
expect("20,000 random moments are all correct", bad, 0);

let threw = false;
try { weeklyTimesAround(Date.now(), { day: "Sunnday", time: "13:00", timeZone: "Australia/Brisbane" }); } catch { threw = true; }
expect("A misspelt day is rejected", threw, true);
threw = false;
try { weeklyTimesAround(Date.now(), { day: "Sunday", time: "1pm", timeZone: "Australia/Brisbane" }); } catch { threw = true; }
expect("A badly written time is rejected", threw, true);
threw = false;
try { weeklyTimesAround(Date.now(), { day: "Sunday", time: "13:00", timeZone: "Australia/Brisbaine" }); } catch { threw = true; }
expect("A misspelt time zone is rejected", threw, true);

expect("Describing a reveal", describeTime(t("2026-11-29T03:00:00Z"), "Australia/Brisbane"), "Sunday 29 November, 1pm");
expect("Describing a time with minutes", describeTime(t("2026-11-26T05:45:00Z"), "Australia/Brisbane"), "Thursday 26 November, 3:45pm");
expect("Describing midday", describeTime(t("2026-11-29T02:00:00Z"), "Australia/Brisbane"), "Sunday 29 November, 12pm");
expect("The Feed's short label", describeShortTime(t("2026-11-29T03:00:00Z"), "Australia/Brisbane"), "Sun 29 Nov · 1:00 pm");
expect("The short label at midday", describeShortTime(t("2026-11-29T02:00:00Z"), "Australia/Brisbane"), "Sun 29 Nov · 12:00 pm");
expect("The short label just after midnight, in Brisbane's day", describeShortTime(t("2026-12-31T14:30:00Z"), "Australia/Brisbane"), "Fri 1 Jan · 12:30 am");
expect("A short date", describeShortDate(t("2026-11-29T03:00:00Z"), "Australia/Brisbane"), "29 Nov");
expect("September is three letters", describeShortDate(t("2026-09-06T03:00:00Z"), "Australia/Brisbane"), "6 Sep");

const now = t("2026-11-29T05:00:00Z");
const ago = (ms) => describeAgo(now - ms, now, "Australia/Brisbane");
expect("Comment time: seconds ago", ago(20_000), "just now");
expect("Comment time: minutes ago", ago(5 * 60_000), "5m");
expect("Comment time: hours ago", ago(3 * 3_600_000), "3h");
expect("Comment time: days ago", ago(2 * 86_400_000), "2d");
expect("Comment time: over a week ago", ago(10 * 86_400_000), "19 Nov");

// The days line above the stereo's countdown, for the reveal on Sunday
// 6 December at 1pm Brisbane (03:00 UTC).
const reveal = t("2026-12-06T03:00:00Z");
const daysLeft = (iso) => describeDaysLeft(t(iso), reveal, "Australia/Brisbane");
expect("Days left: Thursday 9am", daysLeft("2026-12-02T23:00:00Z"), "3 days");
expect("Days left: Friday 2pm (1 day 23 hours)", daysLeft("2026-12-04T04:00:00Z"), "1 day");
expect("Days left: Saturday 1pm exactly (1 day)", daysLeft("2026-12-05T03:00:00Z"), "1 day");
expect("Days left: Saturday 1:00:01pm (under a day, but the reveal is tomorrow)", daysLeft("2026-12-05T03:00:01Z"), "tomorrow");
expect("Days left: Saturday 11:59pm", daysLeft("2026-12-05T13:59:00Z"), "tomorrow");
expect("Days left: Sunday midnight (reveal day)", daysLeft("2026-12-05T14:00:00Z"), "today");
expect("Days left: Sunday 12:59:59pm", daysLeft("2026-12-06T02:59:59Z"), "today");
expect("Days left: just after a reveal (6 days 23 hours)", daysLeft("2026-11-29T03:00:01Z"), "6 days");
expect("Days left: a whole day less 1 ms rounds up to the second, as the countdown does", daysLeft("2026-12-05T03:00:00.001Z"), "1 day");
expect("Days left: never below zero", daysLeft("2026-12-06T03:00:05Z"), "today");
expect("Days left: Saturday 1:00:00.999pm (the digits show 24:00:00, so still 1 day)", daysLeft("2026-12-05T03:00:00.999Z"), "1 day");
expect("Days left: Saturday 11:59:59.999pm (the last moment of tomorrow)", daysLeft("2026-12-05T13:59:59.999Z"), "tomorrow");
// Test mode (DEV_REVEAL_EVERY_MINUTES): a reveal under a minute away.
expect("Days left in test mode: a reveal 30 seconds away, the same day", describeDaysLeft(t("2026-12-05T02:00:00Z"), t("2026-12-05T02:00:30Z"), "Australia/Brisbane"), "today");
expect("Days left in test mode: a reveal 30 seconds away, just after midnight", describeDaysLeft(t("2026-12-05T13:59:45Z"), t("2026-12-05T14:00:15Z"), "Australia/Brisbane"), "tomorrow");

// The whole week before a reveal, in odd steps, with this computer set to
// other time zones (the answer must only depend on Brisbane's clock): the
// days line agrees with the whole days in the countdown's digits, says
// "today" only on the reveal day, and "tomorrow" only when it's under a day
// away on the day before.
const brisbaneDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" });
const ownZone = process.env.TZ;
for (const zone of ["Australia/Brisbane", "Pacific/Kiritimati", "America/New_York", "Europe/London"]) {
  process.env.TZ = zone;
  let wrong = "none";
  let steps = 0;
  for (let at = reveal - 7 * 86_400_000 + 1; at <= reveal; at += 37 * 60_000 + 13_457) {
    const days = Math.floor(Math.max(0, Math.ceil((reveal - at) / 1000)) / 86_400);
    const date = brisbaneDate.format(at);
    const wanted = date === "2026-12-06" ? "today" : days === 0 && date === "2026-12-05" ? "tomorrow" : days === 1 ? "1 day" : `${days} days`;
    const got = describeDaysLeft(at, reveal, "Australia/Brisbane");
    if (got !== wanted && wrong === "none") wrong = `${iso(at)}: ${got}, wanted ${wanted}`;
    steps += 1;
  }
  expect(`Days left: the week in ${steps} steps, with this computer in ${zone}`, wrong, "none");
}
if (ownZone === undefined) delete process.env.TZ;
else process.env.TZ = ownZone;

// Where the clocks change (London, forward an hour at 1am on Sunday 29 March
// 2026), "today" still starts at midnight there.
const london = t("2026-03-29T12:00:00Z"); // Sunday 1pm, summer time
expect("Days left in London: Saturday 11:30pm", describeDaysLeft(t("2026-03-28T23:30:00Z"), london, "Europe/London"), "tomorrow");
expect("Days left in London: Sunday 12:30am (reveal day)", describeDaysLeft(t("2026-03-29T00:30:00Z"), london, "Europe/London"), "today");

console.log(failures === 0 ? "\nAll date checks passed." : `\n${failures} date check(s) failed.`);
process.exitCode = failures ? 1 : 0;
