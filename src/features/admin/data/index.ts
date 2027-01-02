import "server-only";

// The admin centre's data, one file per page or part of one. Every page's call
// goes through the logged-in person's own client, so the database's admin_*
// functions check for themselves that they're an admin. Only Radia Agents'
// weekly report uses the server's (see LoadAs in call.ts).
// Pages import from here, not from the files.
export { loadAdminUsers } from "./users";
export { loadFeedback } from "./feedback";
export { loadMixPrompts, loadMixTimeline } from "./mix";
export { loadMixSchedule } from "./mix-schedule";
export { loadNotificationStats } from "./notifications";
export { CHART_WEEKS, parseActivityRange, type ActivityRange } from "./range";
export {
  loadOverview,
  type DailyActivity,
  type DailyPlaybacks,
  type DailySpotifyOpens,
  type DailySuggestionFriends,
  type KeyActionLatency,
  type Overview,
} from "./overview";
export { loadRetention, type Retention } from "./retention";
export { loadPerformance, type AreaFigures, type Performance, type TimingFigures } from "./performance";
export { loadGoldenRecords, type GoldenRecords } from "./golden-records";
export { loadUsageHeatmap, type UsageHeatmap } from "./usage-heatmap";
