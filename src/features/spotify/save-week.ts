// Stub for /feature spotify-save-week: replaced by the implementation.
// Saving the latest revealed week to Spotify, the parts with no I/O.

export const WEEK_PLAYLIST_DESCRIPTION: string = "";

export function weekPlaylistName(revealAt: string, groupName: string | null): string {
  void revealAt;
  void groupName;
  return undefined as unknown as string;
}

export function weekTrackUris(picks: { spotify_track_id: string }[]): string[] {
  void picks;
  return undefined as unknown as string[];
}

export function hasPlaylistSaving(scopes: readonly string[]): boolean {
  void scopes;
  return undefined as unknown as boolean;
}

export function playlistUrl(id: string): string {
  void id;
  return undefined as unknown as string;
}
