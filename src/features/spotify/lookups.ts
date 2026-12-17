import "server-only";
import type { SongDetails } from "@/lib/music/schema";
import type { LookupFailure, SongSummary } from "@/lib/music/service";

// Stub for /feature spotify-search: replaced by the implementation.
export async function searchSongsFor(userId: string, query: string): Promise<SongSummary[]> {
  void userId;
  void query;
  return [];
}

// Stub for /feature spotify-search: replaced by the implementation.
export async function getSongFor(
  userId: string,
  id: string,
  options?: { previous?: SongDetails | null },
): Promise<SongDetails | null> {
  void userId;
  void id;
  void options;
  return null;
}

// Stub for /feature spotify-search: replaced by the implementation.
export function lookupDetail(source: "user" | "app", failure: LookupFailure | null): string {
  void source;
  void failure;
  return "";
}
