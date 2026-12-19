// "Turn into a playlist", the parts with no I/O: the default name and the
// description, checking the chosen name and cover, the week's song list for
// the sheet, the ticked songs' Spotify URIs, what a connection may do, and a
// playlist's address.
//
// Only song IDs, the chosen name, the description, public or private and the
// chosen cover go to Spotify: never who picked what, captions or likes.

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

export function hasPlaylistSaving(scopes: readonly string[]): boolean {
  return scopes.includes("playlist-modify-private");
}

export function playlistUrl(id: string): string {
  return `https://open.spotify.com/playlist/${id}`;
}

// "Turn into a playlist": a playlist's name is at most 100 characters, and its
// cover a JPEG of at most 256 KB as base64 (Spotify's own limit).
export const PLAYLIST_NAME_MAX = 100;
export const COVER_MAX_BASE64 = 256 * 1024;

// The name trimmed, or why it can't be used. Counted in characters, so an
// emoji counts once.
export function checkPlaylistName(name: string): { ok: true; name: string } | { ok: false; error: "empty" | "too-long" } {
  const trimmed = name.trim();
  if (trimmed === "") return { ok: false, error: "empty" };
  if (Array.from(trimmed).length > PLAYLIST_NAME_MAX) return { ok: false, error: "too-long" };
  return { ok: true, name: trimmed };
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const BASE64_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// The first three bytes of some base64 (at least 4 characters of it).
function firstBytes(base64: string): number[] {
  const [a, b, c, d] = Array.from(base64.slice(0, 4), (char) => BASE64_DIGITS.indexOf(char));
  return [(a << 2) | (b >> 4), ((b & 15) << 4) | (c >> 2), ((c & 3) << 6) | d];
}

// Whether a cover is plain base64 (no data: prefix), small enough for
// Spotify, and a JPEG (its bytes start FF D8 FF).
export function checkCover(base64: string): boolean {
  if (base64.length < 4 || base64.length > COVER_MAX_BASE64 || !BASE64.test(base64)) return false;
  const [first, second, third] = firstBytes(base64);
  return first === 0xff && second === 0xd8 && third === 0xff;
}

export function hasCoverUpload(scopes: readonly string[]): boolean {
  return scopes.includes("ugc-image-upload");
}

// A song in the sheet's list: liked when the person liked (on Radia) any pick
// of it that week.
export type WeekSong = { trackId: string; title: string; artist: string; artworkUrl: string | null; liked: boolean };

// The week's songs for the sheet, in the picks' (the Feed's) order, each
// Spotify song once at its first place, leaving out IDs that aren't Spotify's.
export function weekSongList(
  picks: { id: string; spotify_track_id: string; track_name: string; artist_name: string; album_art_url: string | null }[],
  likedPickIds: ReadonlySet<string>,
): WeekSong[] {
  const byTrack = new Map<string, WeekSong>();
  for (const pick of picks) {
    const id = pick.spotify_track_id;
    if (!SPOTIFY_TRACK_ID.test(id)) continue;
    const liked = likedPickIds.has(pick.id);
    const known = byTrack.get(id);
    if (known) {
      known.liked ||= liked;
      continue;
    }
    byTrack.set(id, { trackId: id, title: pick.track_name, artist: pick.artist_name, artworkUrl: pick.album_art_url, liked });
  }
  return [...byTrack.values()];
}

// The ticked songs as spotify:track:<id>: only songs in the list, in the
// list's order, each once.
export function chosenTrackUris(songs: readonly WeekSong[], chosenIds: readonly string[]): string[] {
  const chosen = new Set(chosenIds);
  return songs.filter((song) => chosen.has(song.trackId)).map((song) => `spotify:track:${song.trackId}`);
}
