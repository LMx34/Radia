// Stub for /feature music-service: replaced by the implementation.

export type MatchQuery = { title: string; artists: string; durationMs?: number | null };

export type MatchCandidate = { title?: string; artist?: string; durationMs?: number | null };

// Stub for /feature music-service: replaced by the implementation.
export function chooseMatch<T extends MatchCandidate>(query: MatchQuery, candidates: T[]): T | null {
  void query;
  void candidates;
  return null;
}

// Stub for /feature music-service: replaced by the implementation.
export function stripExtras(title: string): string {
  void title;
  return "";
}

// Stub for /feature music-service: replaced by the implementation.
export function splitArtists(artists: string): string[] {
  void artists;
  return [];
}
