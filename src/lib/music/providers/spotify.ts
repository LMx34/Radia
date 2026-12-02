// Stub for /feature music-service: replaced by the implementation.
import type { Catalogue } from "@/lib/music/service";

export type SpotifyTrack = {
  id: string;
  name: string;
  artists: string;
  albumName: string;
  albumArtUrl: string | null;
  albumArtSmallUrl: string | null;
  spotifyUrl: string;
  durationMs: number | null;
  isrc: string | null;
};

// Stub for /feature music-service: replaced by the implementation.
export class SpotifyError extends Error {
  status?: number;
  details?: unknown;

  constructor(message = "", status?: number, details?: unknown) {
    super(message);
    this.name = "SpotifyError";
    this.status = status;
    this.details = details;
  }
}

// Stub for /feature music-service: replaced by the implementation.
export async function searchTracks(query: string): Promise<SpotifyTrack[]> {
  void query;
  return [];
}

// Stub for /feature music-service: replaced by the implementation.
export async function getTrack(id: string): Promise<SpotifyTrack | null> {
  void id;
  return null;
}

// Stub for /feature music-service: replaced by the implementation.
export const spotifyCatalogue: Catalogue = {
  search: async () => [],
  getSong: async () => null,
};
