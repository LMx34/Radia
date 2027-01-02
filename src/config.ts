// Radia's settings. Change these to change how the app behaves.

// When everyone's picks are revealed each week.
// - day: a day of the week, in English.
// - time: 24-hour clock, so "13:00" is 1pm.
// - timeZone: a time zone name. Brisbane has no daylight saving.
export const REVEAL_SCHEDULE = {
  day: "Sunday",
  time: "13:00",
  timeZone: "Australia/Brisbane",
} as const;

// Notifications: the Sunday reminder goes this many hours before the reveal
// (so 10am, for a 1pm reveal), to anyone who hasn't picked a song yet.
export const REMINDER_HOURS_BEFORE_REVEAL = 3;

// The last call goes from this many hours before the reveal (Saturday 1pm,
// for a Sunday 1pm reveal) until the reminder takes over, to anyone who
// hasn't picked yet.
export const LAST_CALL_HOURS_BEFORE_REVEAL = 24;

// Notification services (Apple's, Google's…) are told this address belongs
// to whoever sends Radia's notifications.
export const NOTIFICATIONS_CONTACT = "https://radia-omega.vercel.app";

// The admin centre's latency rating: how long each key action should take
// (in milliseconds). Over the last 7 days, an action is "excellent" if 99% of
// its timings are within its target, "good" if 95% are, "okay" if 90% are,
// and "bad" otherwise. The overall rating is the worst of them.
export const LATENCY_TARGETS_MS = {
  "song-search": 1000, // typing settled → song results shown
  "people-search": 600, // typing settled → people results shown
  "preview-start": 1500, // tap play → sound
  "page-lcp": 2500, // a full page load's largest paint (Google's "good")
} as const;

// Fewer timings than this in the period and an action shows "Not enough data
// yet" rather than a rating.
export const MIN_LATENCY_SAMPLES = 20;

// Festive looks, each shown from `from` to `to` every year, both days
// included, in FESTIVE_TIME_ZONE. Dates are "MM-DD" (a window may cross New
// Year, such as 12-20 to 01-02). The first that matches today wins; outside
// them all, Radia looks as usual (src/features/festive/).
// - christmas: fairy lights, snow and a Santa on the like button.
// - new-year: gold tinsel, streamers, fireworks, a party hat on the stereo
//   and a champagne-gold like button.
export const FESTIVE_SEASONS = [
  { theme: "christmas", from: "12-01", to: "12-29" },
  { theme: "new-year", from: "01-01", to: "01-03" },
] as const;

export const FESTIVE_TIME_ZONE = "Australia/Brisbane";

// The walkthrough and "Pick your first song" show by themselves only to
// accounts made from this moment on (midnight, Brisbane time). Anyone can see
// the walkthrough from Settings.
export const ONBOARDING_FROM: string = "2027-01-01T00:00:00+10:00";

// The first reveal with golden records (Sunday 3 January 2027, 1pm in
// Brisbane). Earlier weeks' posts show nothing about them, and the
// introduction waits for it.
export const GOLDEN_RECORD_FROM: string = "2027-01-03T13:00:00+10:00";

// Radia Agents: the most its Claude calls may cost in a calendar month
// (Brisbane time), and how much of that only the weekly reports may use. The
// database enforces them (agent_set_aside), so change them in a migration too.
export const AGENT_MONTHLY_LIMIT_USD = 10;
export const AGENT_REPORT_RESERVE_USD = 3;
