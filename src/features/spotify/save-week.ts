// Saving the latest revealed week to Spotify, the parts with no I/O: the
// playlist's name and description, the songs' Spotify URIs, whether a
// connection may make playlists, and a playlist's address.
//
// Only song IDs, the date, "Radia" and (for a group) the group's name go to
// Spotify: never who picked what, or their captions.

export const WEEK_PLAYLIST_DESCRIPTION = "Songs of the week from Radia";

const GROUP_NAME_MAX = 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Brisbane is UTC+10 all year (no daylight saving), as REVEAL_SCHEDULE says.
const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000;

// "Radia · 20 Dec 2026", or "Sunday Club · Radia · 20 Dec 2026" for a group
// (its name cut to 60 characters). The date is the reveal's, in Brisbane.
export function weekPlaylistName(revealAt: string, groupName: string | null): string {
  const local = new Date(Date.parse(revealAt) + BRISBANE_OFFSET_MS);
  const date = `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}`;
  const name = `Radia · ${date}`;
  return groupName === null ? name : `${Array.from(groupName).slice(0, GROUP_NAME_MAX).join("")} · ${name}`;
}

const SPOTIFY_TRACK_ID = /^[0-9A-Za-z]{22}$/;

// Each pick's song as spotify:track:<id>, in the picks' order, a song picked
// by several people once (at its first place), leaving out IDs that aren't
// Spotify's.
export function weekTrackUris(picks: { spotify_track_id: string }[]): string[] {
  const seen = new Set<string>();
  const uris: string[] = [];
  for (const { spotify_track_id: id } of picks) {
    if (!SPOTIFY_TRACK_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    uris.push(`spotify:track:${id}`);
  }
  return uris;
}

export function hasPlaylistSaving(scopes: readonly string[]): boolean {
  return scopes.includes("playlist-modify-private");
}

export function playlistUrl(id: string): string {
  return `https://open.spotify.com/playlist/${id}`;
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export const PLAYLIST_NAME_MAX = 0;

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export const COVER_MAX_BASE64 = 0;

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export function checkPlaylistName(name: string): { ok: true; name: string } | { ok: false; error: "empty" | "too-long" } {
  void name;
  return undefined as unknown as { ok: true; name: string };
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export function checkCover(base64: string): boolean {
  void base64;
  return undefined as unknown as boolean;
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export function hasCoverUpload(scopes: readonly string[]): boolean {
  void scopes;
  return undefined as unknown as boolean;
}

export type WeekSong = { trackId: string; title: string; artist: string; artworkUrl: string | null; liked: boolean };

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export function weekSongList(
  picks: { id: string; spotify_track_id: string; track_name: string; artist_name: string; album_art_url: string | null }[],
  likedPickIds: ReadonlySet<string>,
): WeekSong[] {
  void picks;
  void likedPickIds;
  return [];
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export function chosenTrackUris(songs: readonly WeekSong[], chosenIds: readonly string[]): string[] {
  void songs;
  void chosenIds;
  return [];
}
