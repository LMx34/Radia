import { chooseMatch, splitArtists, stripExtras, type MatchQuery } from "@/lib/music/matching";
import type { MusicSource } from "@/lib/music/service";

// Deezer's public API: free, no key, about 50 requests every 5 seconds. It
// gives the song's Deezer link and a 30-second preview.
//
// Deezer's preview addresses are signed and expire, so Radia stores only the
// track's ID, and /api/previews/deezer/<id> fetches a fresh address each time
// someone plays it (getFreshDeezerPreviewUrl).

const API = "https://api.deezer.com";
const TIMEOUT_MS = 6000;
const DEEZER_ID = /^\d{1,20}$/;

type DeezerTrack = {
  id?: number | string;
  title?: string;
  duration?: number; // seconds
  preview?: string;
  artist?: { name?: string };
  error?: unknown;
};

type Found = { deezerId: string; deezerUrl: string; hasPreview: boolean };

// The song on Deezer, or null if there's no match. Looks it up by ISRC first
// (the recording's own code, when Spotify gives it), and searches by artist
// and title if that gives nothing or a different song. Never throws.
export async function findOnDeezer(query: MatchQuery & { isrc?: string | null }): Promise<Found | null> {
  try {
    if (query.isrc && /^[A-Za-z0-9]{1,20}$/.test(query.isrc)) {
      const track = await getJson<DeezerTrack>(`${API}/track/isrc:${encodeURIComponent(query.isrc)}`);
      const match = track && !track.error ? chooseMatch(query, [toCandidate(track)]) : null;
      const found = match && toFound(match.track);
      if (found) return found;
    }

    const artist = splitArtists(query.artists)[0] ?? query.artists;
    const params = new URLSearchParams({ q: `artist:"${clean(artist)}" track:"${clean(stripExtras(query.title))}"`, limit: "15" });
    const body = await getJson<{ data?: DeezerTrack[] }>(`${API}/search?${params}`);
    const tracks = Array.isArray(body?.data) ? body.data : [];
    const match = chooseMatch(query, tracks.map(toCandidate));
    return match ? toFound(match.track) : null;
  } catch {
    return null;
  }
}

// A playable address for a Deezer track's preview, fetched fresh, or null.
// Only Deezer's own preview servers (https, on dzcdn.net) are accepted, so the
// route that uses this can't be made to send people anywhere else.
export async function getFreshDeezerPreviewUrl(id: string): Promise<string | null> {
  if (!DEEZER_ID.test(id)) return null;
  try {
    const track = await getJson<DeezerTrack>(`${API}/track/${id}`);
    if (!track || track.error || typeof track.preview !== "string" || !track.preview) return null;
    const url = new URL(track.preview);
    const onDeezer = url.hostname === "dzcdn.net" || url.hostname.endsWith(".dzcdn.net");
    return url.protocol === "https:" && onDeezer ? track.preview : null;
  } catch {
    return null;
  }
}

export const deezerSource: MusicSource = {
  name: "Deezer",
  async find(song) {
    const found = await findOnDeezer({
      title: song.title,
      artists: song.artists.join(", "),
      durationMs: song.durationMs,
      isrc: song.isrc,
    });
    if (!found) return null;
    return { previews: { deezerId: found.hasPreview ? found.deezerId : null }, links: { deezer: found.deezerUrl } };
  },
};

// The JSON answer, or null for an error status. Throws if Deezer can't be
// reached or is too slow (the callers catch it).
async function getJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) return null;
  return (await response.json()) as T;
}

function toCandidate(track: DeezerTrack) {
  return {
    title: track.title,
    artist: track.artist?.name,
    durationMs: typeof track.duration === "number" ? track.duration * 1000 : null,
    track,
  };
}

function toFound(track: DeezerTrack): Found | null {
  const id = String(track.id ?? "");
  if (!DEEZER_ID.test(id)) return null;
  return {
    deezerId: id,
    deezerUrl: `https://www.deezer.com/track/${id}`,
    hasPreview: typeof track.preview === "string" && track.preview.length > 0,
  };
}

// Quotes would end Deezer's artist:"…" and track:"…" filters early.
function clean(text: string): string {
  return text.replace(/"/g, " ").trim();
}
