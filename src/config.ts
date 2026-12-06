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

// Notification services (Apple's, Google's…) are told this address belongs
// to whoever sends Radia's notifications.
export const NOTIFICATIONS_CONTACT = "https://radia-omega.vercel.app";

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export const LATENCY_TARGETS_MS = {
  "song-search": 0,
  "people-search": 0,
  "preview-start": 0,
  "page-lcp": 0,
} as const;

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export const MIN_LATENCY_SAMPLES = 0;
