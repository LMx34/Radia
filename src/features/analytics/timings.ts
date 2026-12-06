// Stub for /feature admin-centre-collect: replaced by the implementation.
export const TIMING_KINDS = [
  "song-search",
  "people-search",
  "preview-start",
  "page-ttfb",
  "page-fcp",
  "page-lcp",
  "song-search-server",
  "people-search-server",
  "deezer-preview-server",
] as const;

export type TimingKind = (typeof TIMING_KINDS)[number];

export type TimingEvent = { kind: TimingKind; ms: number; ok: boolean; detail: string | null };

export const MAX_TIMING_MS = 120_000;
export const MAX_TIMING_BATCH = 20;

// Stub for /feature admin-centre-collect: replaced by the implementation.
export function parseTimingBatch(body: unknown): TimingEvent[] | null {
  void body;
  return null;
}
