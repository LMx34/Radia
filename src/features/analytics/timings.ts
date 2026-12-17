// The timings Radia records for the admin centre's Performance page: how long
// searches, previews and page loads take. The browser sends its own through
// /api/timings; three API routes record theirs on the server. The database's
// record_timings() checks the same rules again before storing anything.

// The same thirteen kinds are listed in the database: the timings.kind check,
// record_timings() and private.require_timing_kind() (latest in
// supabase/migrations/20261217230000_spotify_save_week.sql). Change all of
// them together.
export const TIMING_KINDS = [
  // Measured in the browser: what people actually wait for.
  "song-search", // typing settled → results shown
  "people-search", // typing settled → results shown
  "preview-start", // tap play → sound starts (detail: itunes or deezer)
  "page-ttfb", // the first page of a visit: time to first byte…
  "page-fcp", // …first contentful paint…
  "page-lcp", // …and largest contentful paint (detail: pageName)
  // Measured on the server: how long the route itself took.
  "song-search-server", // /api/search
  "people-search-server", // /api/people
  "deezer-preview-server", // /api/previews/deezer/[id]
  // Song lookups, with a detail naming whose Spotify keys were used and why one
  // failed (src/features/spotify/lookups.ts). song-search-server has it too.
  "song-lookup-server", // saving a pick or a Midweek Mix answer
  // The song search's suggestions and playlists from the person's own Spotify
  // (src/features/spotify/listening-server.ts): detail "user", or why it failed.
  "spotify-suggestions-server", // /api/spotify/suggestions
  "spotify-playlists-server", // /api/spotify/playlists and /api/spotify/playlists/[id]
  // Saving the latest week as a playlist in the person's own Spotify
  // (src/features/spotify/save-week-server.ts): detail "user", or why it failed.
  "spotify-save-week-server",
] as const;

export type TimingKind = (typeof TIMING_KINDS)[number];

export type TimingEvent = { kind: TimingKind; ms: number; ok: boolean; detail: string | null };

export const MAX_TIMING_MS = 120_000;
export const MAX_TIMING_BATCH = 20;

const DETAIL = /^[a-z0-9-]{1,32}$/;

export function isTimingKind(value: unknown): value is TimingKind {
  return typeof value === "string" && (TIMING_KINDS as readonly string[]).includes(value);
}

export function isTimingDetail(value: unknown): value is string {
  return typeof value === "string" && DETAIL.test(value);
}

// Checks a batch sent by the browser: { events: [...] } with 1 to 20 events.
// All or nothing: one bad event refuses the whole batch (null).
export function parseTimingBatch(body: unknown): TimingEvent[] | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events) || events.length < 1 || events.length > MAX_TIMING_BATCH) return null;

  const parsed: TimingEvent[] = [];
  for (const event of events) {
    const checked = parseTimingEvent(event);
    if (!checked) return null;
    parsed.push(checked);
  }
  return parsed;
}

function parseTimingEvent(event: unknown): TimingEvent | null {
  if (typeof event !== "object" || event === null || Array.isArray(event)) return null;
  const { kind, ms, ok, detail } = event as Record<string, unknown>;
  if (!isTimingKind(kind)) return null;
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  const rounded = Math.round(ms);
  if (rounded < 0 || rounded > MAX_TIMING_MS || ms < 0 || ms > MAX_TIMING_MS) return null;
  if (typeof ok !== "boolean") return null;
  if (detail !== undefined && detail !== null && !isTimingDetail(detail)) return null;
  return { kind, ms: rounded, ok, detail: detail ?? null };
}
