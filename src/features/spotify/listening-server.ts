// Stub for /feature spotify-listening: replaced by the implementation.
import "server-only";
import type { Suggestion } from "@/features/spotify/listening";
import type { LookupFailure, SongSummary } from "@/lib/music/service";

export type PlaylistSummary = { id: string; name: string; coverUrl: string | null; songs: number };

// Stub for /feature spotify-listening: replaced by the implementation.
export async function getSuggestionsFor(
  userId: string,
  now?: Date,
): Promise<{ kind: "hidden" } | { kind: "ok"; suggestions: Suggestion[] }> {
  void userId;
  void now;
  return undefined as unknown as { kind: "hidden" };
}

// Stub for /feature spotify-listening: replaced by the implementation.
export async function getPlaylistsFor(
  userId: string,
  offset: number,
): Promise<
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "ok"; playlists: PlaylistSummary[]; next: number | null }
  | { kind: "failed" }
> {
  void userId;
  void offset;
  return undefined as unknown as { kind: "hidden" };
}

// Stub for /feature spotify-listening: replaced by the implementation.
export async function getPlaylistSongsFor(
  userId: string,
  playlistId: string,
  offset: number,
): Promise<
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "not-found" }
  | { kind: "ok"; name: string; songs: SongSummary[]; next: number | null }
  | { kind: "failed" }
> {
  void userId;
  void playlistId;
  void offset;
  return undefined as unknown as { kind: "hidden" };
}

// Stub for /feature spotify-listening: replaced by the implementation.
export async function savePlaysForEveryone(): Promise<{
  people: number;
  saved: number;
  failures: Record<LookupFailure, number>;
}> {
  return undefined as unknown as { people: number; saved: number; failures: Record<LookupFailure, number> };
}
