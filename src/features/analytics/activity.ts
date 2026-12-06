// The open app tells the server it's in use (POST /api/activity) when a page
// first loads and when it comes back into view, but at most this often. The
// database's record_visit() then decides whether that's a new visit (30
// minutes or more since the person was last seen) or the same one.
export const ACTIVITY_INTERVAL_MS = 300_000; // 5 minutes

export function shouldReportActivity(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= ACTIVITY_INTERVAL_MS;
}
