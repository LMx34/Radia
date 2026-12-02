// Picking up where you left off, in the Home Screen app.
//
// On an iPhone, a Home Screen app that goes into the background (while you
// listen in Spotify, say) can be closed or reset by iOS, and it then opens
// again on its start page, Home. So Radia keeps a note of where you were,
// on this device:
//   - the page, in a cookie that lasts 30 minutes from when you leave. If
//     the app opens on Home while it's there, the server sends it straight
//     back to that page instead (src/lib/supabase/proxy.ts), so Home never
//     shows;
//   - the post in view and how far down you'd scrolled, in localStorage, so
//     the page scrolls back to where you were.
// ResumeTracker (src/features/navigation/resume-tracker.tsx) keeps both up to date.
// It's only in the Home Screen app: a browser tab keeps its own place. The
// reveal never replays when you're put back, because the note is just the
// page (never "?reveal=1").

export const RESUME_COOKIE = "radia-resume";
export const PLACE_KEY = "radia:resume"; // localStorage
export const RESUME_WITHIN_S = 30 * 60;

// The pages worth going back to: the Feed, People, a profile, a group, the
// song picker, Settings or a post.
export const RESUMABLE_PATH =
  /^\/(?:feed|people|groups|pick|settings|posts)(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/;

export type Place = {
  path: string; // e.g. "/feed"
  scrollY: number;
  postId: string | null; // on the Feed, the post at the top of the screen
  postOffset: number; // how far its top was from the top of the screen
  at: number; // when this was noted
};
