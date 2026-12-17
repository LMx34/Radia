import type { NextRequest } from "next/server";

// Shared by the playlists routes (src/app/api/spotify/playlists/) and the
// song search that shows their answers.

export const PLAYLISTS_FAILED = "Couldn’t load your playlists. Please try again.";
export const PLAYLIST_FAILED = "Couldn’t load this playlist. Please try again.";
export const PLAYLIST_NOT_LISTED = "Spotify won’t show this playlist’s songs.";

// Spotify's own limit on how far into a list it goes.
const MAX_OFFSET = 100_000;

// ?offset=N as a whole number from 0, or 0 for anything else.
export function offsetParam(request: NextRequest): number {
  const value = request.nextUrl.searchParams.get("offset") ?? "";
  if (!/^\d{1,6}$/.test(value)) return 0;
  return Math.min(Number(value), MAX_OFFSET);
}
