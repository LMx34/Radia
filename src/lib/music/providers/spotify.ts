import "server-only";
import type { Catalogue, CatalogueSong } from "@/lib/music/service";

// Talks to the Spotify Web API from the server, using the app's own keys
// (the "Client Credentials" flow), or a person's own access token when they've
// connected Spotify and the caller passes it (src/features/spotify/lookups.ts).
// The client secret and people's tokens never reach the browser.

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const SEARCH_URL = "https://api.spotify.com/v1/search";
const TRACK_URL = "https://api.spotify.com/v1/tracks";

// With no Spotify user logged in, Spotify needs to know which country's
// catalogue to search.
const MARKET = "AU";

// Spotify allows at most 10 results per search request (2026 rules).
const SEARCH_LIMIT = 10;

export type SpotifyTrack = {
  id: string;
  name: string;
  artists: string;
  albumName: string;
  albumArtUrl: string | null; // the biggest cover, about 640px
  albumArtSmallUrl: string | null; // about 300px, for lists
  spotifyUrl: string;
  durationMs: number | null; // the song's length, used to find its preview
  isrc: string | null; // the recording's own code, used to find it on Deezer
};

type SpotifyTrackResponse = {
  id: string;
  name: string;
  artists: { name: string }[];
  album: { name: string; images: { url: string; width: number | null }[] };
  external_urls: { spotify: string };
  duration_ms?: number;
  external_ids?: { isrc?: string };
  explicit?: boolean;
};

export class SpotifyError extends Error {
  status?: number;
  details?: unknown;

  constructor(message: string, status?: number, details?: unknown) {
    super(message);
    this.name = "SpotifyError";
    this.status = status;
    this.details = details;
  }
}

let cachedToken: { value: string; expiresAt: number } | null = null;

// A Spotify token lasts about an hour, so reuse it until just before it expires.
async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new SpotifyError(
      "SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET is missing from .env.local",
    );
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!response.ok) {
    throw new SpotifyError(
      "Spotify didn't accept the app's keys",
      response.status,
      await readBody(response),
    );
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in: number;
  };
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return cachedToken.value;
}

export async function searchTracks(query: string): Promise<SpotifyTrack[]> {
  return (await searchRaw(query)).map(toTrack);
}

// One song by its Spotify ID, or null if Spotify has no such song.
export async function getTrack(id: string): Promise<SpotifyTrack | null> {
  const track = await getRaw(id);
  return track ? toTrack(track) : null;
}

// The Authorization header: the person's own token when given (Radia's own
// token is then never fetched), otherwise Radia's.
async function authorisation(userToken?: string): Promise<string> {
  return `Bearer ${userToken ?? (await getAccessToken())}`;
}

async function searchRaw(query: string, userToken?: string): Promise<SpotifyTrackResponse[]> {
  const params = new URLSearchParams({
    q: query,
    type: "track",
    market: MARKET,
    limit: String(SEARCH_LIMIT),
  });

  // With a person's token, Spotify puts their own country's catalogue ahead
  // of `market`.
  const response = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { Authorization: await authorisation(userToken) },
  });
  if (!response.ok) {
    throw new SpotifyError(
      "Spotify search failed",
      response.status,
      await readBody(response),
    );
  }

  const data = (await response.json()) as {
    tracks?: { items?: (SpotifyTrackResponse | null)[] };
  };
  return (data.tracks?.items ?? [])
    .filter((track) => track !== null);
}

async function getRaw(id: string, userToken?: string): Promise<SpotifyTrackResponse | null> {
  if (!/^[0-9A-Za-z]{1,64}$/.test(id)) return null;

  const response = await fetch(`${TRACK_URL}/${id}?market=${MARKET}`, {
    headers: { Authorization: await authorisation(userToken) },
  });
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) {
    throw new SpotifyError(
      "Spotify song lookup failed",
      response.status,
      await readBody(response),
    );
  }
  return (await response.json()) as SpotifyTrackResponse;
}

function toTrack(track: SpotifyTrackResponse): SpotifyTrack {
  // Spotify lists album covers largest first (usually 640, 300 and 64px).
  const images = track.album.images;
  const small = images.findLast((image) => (image.width ?? 0) >= 150) ?? images[0];
  return {
    id: track.id,
    name: track.name,
    artists: track.artists.map((artist) => artist.name).join(", "),
    albumName: track.album.name,
    albumArtUrl: images[0]?.url ?? null,
    albumArtSmallUrl: small?.url ?? null,
    spotifyUrl: track.external_urls.spotify,
    durationMs: typeof track.duration_ms === "number" ? track.duration_ms : null,
    isrc: typeof track.external_ids?.isrc === "string" && track.external_ids.isrc ? track.external_ids.isrc : null,
  };
}

// Spotify as the music service's catalogue (src/lib/music/service.ts), with
// Radia's keys or, given one, a person's own access token.
export const spotifyCatalogue: Catalogue = {
  async search(query, userToken) {
    return (await searchRaw(query, userToken)).map(toCatalogueSong);
  },
  async getSong(id, userToken) {
    const track = await getRaw(id, userToken);
    return track ? toCatalogueSong(track) : null;
  },
};

// Built from Spotify's own artist list, so a name with a comma in it
// ("Tyler, The Creator") stays whole.
function toCatalogueSong(response: SpotifyTrackResponse): CatalogueSong {
  const track = toTrack(response);
  return {
    id: track.id,
    title: track.name,
    artists: response.artists.map((artist) => artist.name).filter(Boolean),
    album: track.albumName,
    durationMs: track.durationMs,
    isrc: track.isrc,
    cover: track.albumArtUrl ? { large: track.albumArtUrl, small: track.albumArtSmallUrl ?? track.albumArtUrl } : null,
    spotifyUrl: track.spotifyUrl,
    explicit: typeof response.explicit === "boolean" ? response.explicit : null,
  };
}

// ---------------------------------------------------------------------------
// A person's own listening and playlists (always with their own token), for
// the song search's suggestions and playlists (src/features/spotify/
// listening-server.ts). Failures throw SpotifyError with Spotify's status and
// body, so the caller can tell why (MusicError's reason).
// ---------------------------------------------------------------------------

const API = "https://api.spotify.com/v1";

// A song as search results show it (the same shape as SongSummary).
export type SpotifySongSummary = {
  id: string;
  title: string;
  artists: string;
  album: string;
  coverSmallUrl: string | null;
  explicit: boolean;
};

export type SpotifyPlay = { playedAt: string; track: SpotifySongSummary };

export type SpotifyPlaylistSummary = { id: string; name: string; coverUrl: string | null; songs: number; ownerId: string | null };

type Page<T> = { items?: (T | null)[]; total?: number; offset?: number; limit?: number; next?: string | null };

async function getJson<T>(url: string, userToken: string, what: string): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${userToken}` } });
  if (!response.ok) throw new SpotifyError(what, response.status, await readBody(response));
  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new SpotifyError(`${what}: an unusable answer`, response.status, error instanceof Error ? error.name : null);
  }
}

// A real song from a play or a playlist, or null for anything else: podcast
// episodes, local files (no Spotify ID), missing entries and songs Spotify
// marks unplayable.
export function songSummaryOf(value: unknown): SpotifySongSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const track = value as Partial<SpotifyTrackResponse> & { type?: unknown; is_local?: unknown; is_playable?: unknown };
  if (track.type !== undefined && track.type !== "track") return null;
  if (track.is_local === true || track.is_playable === false) return null;
  if (typeof track.id !== "string" || !/^[0-9A-Za-z]{1,64}$/.test(track.id) || typeof track.name !== "string") return null;
  const images = Array.isArray(track.album?.images) ? track.album.images : [];
  const small = images.findLast((image) => (image.width ?? 0) >= 150) ?? images[0];
  return {
    id: track.id,
    title: track.name,
    artists: (Array.isArray(track.artists) ? track.artists : []).map((artist) => artist.name).filter(Boolean).join(", "),
    album: typeof track.album?.name === "string" ? track.album.name : "",
    coverSmallUrl: typeof small?.url === "string" ? small.url : null,
    explicit: track.explicit === true,
  };
}

// The person's last plays (at most 50, newest first), only after `after`
// (milliseconds since 1970) when given. Songs only.
export async function getRecentlyPlayed(userToken: string, after?: number): Promise<SpotifyPlay[]> {
  const params = new URLSearchParams({ limit: "50" });
  if (after !== undefined) params.set("after", String(after));
  const data = await getJson<Page<{ track?: unknown; played_at?: unknown }>>(
    `${API}/me/player/recently-played?${params}`,
    userToken,
    "Spotify's recently played failed",
  );
  const plays: SpotifyPlay[] = [];
  for (const item of data.items ?? []) {
    const track = songSummaryOf(item?.track);
    const playedAt = item?.played_at;
    if (track && typeof playedAt === "string" && Number.isFinite(Date.parse(playedAt))) plays.push({ playedAt, track });
  }
  return plays;
}

// The next offset of a page, or null on the last.
function nextOffset(page: Page<unknown>, offset: number, limit: number): number | null {
  const total = typeof page.total === "number" ? page.total : 0;
  return offset + limit < total ? offset + limit : null;
}

// A page of the person's playlists (owned and followed), in Spotify's order.
export async function getMyPlaylists(
  userToken: string,
  offset: number,
  limit: number,
): Promise<{ playlists: SpotifyPlaylistSummary[]; next: number | null }> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const data = await getJson<Page<{
    id?: unknown;
    name?: unknown;
    images?: { url?: unknown }[] | null;
    owner?: { id?: unknown } | null;
    items?: { total?: unknown } | null;
    tracks?: { total?: unknown } | null;
  }>>(`${API}/me/playlists?${params}`, userToken, "Spotify's playlists failed");

  const playlists: SpotifyPlaylistSummary[] = [];
  for (const item of data.items ?? []) {
    if (!item || typeof item.id !== "string" || typeof item.name !== "string") continue;
    const cover = Array.isArray(item.images) ? item.images[0]?.url : undefined;
    const songs = item.items?.total ?? item.tracks?.total;
    playlists.push({
      id: item.id,
      name: item.name,
      coverUrl: typeof cover === "string" ? cover : null,
      songs: typeof songs === "number" ? songs : 0,
      ownerId: typeof item.owner?.id === "string" ? item.owner.id : null,
    });
  }
  return { playlists, next: nextOffset(data, offset, limit) };
}

// A playlist's name and a page of its songs, or null when Spotify won't list
// it (404, as for its own editorial playlists).
export async function getPlaylistSongs(
  userToken: string,
  playlistId: string,
  offset: number,
  limit: number,
): Promise<{ name: string; songs: SpotifySongSummary[]; next: number | null } | null> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const ask = <T>(url: string, what: string) =>
    getJson<T>(url, userToken, what).then(
      (value) => ({ found: true as const, value }),
      (error: unknown) => {
        if (error instanceof SpotifyError && error.status === 404) return { found: false as const };
        throw error;
      },
    );
  const [playlist, page] = await Promise.all([
    ask<{ name?: unknown }>(`${API}/playlists/${playlistId}?fields=name`, "Spotify's playlist failed"),
    ask<Page<{ item?: unknown; track?: unknown }>>(`${API}/playlists/${playlistId}/items?${params}`, "Spotify's playlist songs failed"),
  ]);
  if (!playlist.found || !page.found) return null;

  const songs: SpotifySongSummary[] = [];
  for (const entry of page.value.items ?? []) {
    const song = songSummaryOf(entry?.item ?? entry?.track);
    if (song) songs.push(song);
  }
  return {
    name: typeof playlist.value.name === "string" ? playlist.value.name : "",
    songs,
    next: nextOffset(page.value, offset, limit),
  };
}

// Sends JSON to Spotify with the person's own token. The caller checks the answer.
function sendJson(url: string, userToken: string, method: "POST" | "PUT", body: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: { Authorization: `Bearer ${userToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Makes a private playlist in the person's own account (POST /me/playlists,
// public: false; needs playlist-modify-private), and gives its ID.
export async function createPrivatePlaylist(userToken: string, name: string, description: string): Promise<{ id: string }> {
  const what = "Making a Spotify playlist failed";
  const response = await sendJson(`${API}/me/playlists`, userToken, "POST", { name, description, public: false });
  if (!response.ok) throw new SpotifyError(what, response.status, await readBody(response));
  const data = (await readBody(response)) as { id?: unknown } | null;
  if (typeof data?.id !== "string" || !/^[0-9A-Za-z]{1,64}$/.test(data.id)) {
    throw new SpotifyError(`${what}: an unusable answer`, response.status);
  }
  return { id: data.id };
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export async function createPlaylist(userToken: string, name: string, description: string, isPublic: boolean): Promise<{ id: string }> {
  void userToken;
  void name;
  void description;
  void isPublic;
  return { id: "" };
}

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export async function uploadPlaylistCover(userToken: string, playlistId: string, jpegBase64: string): Promise<void> {
  void userToken;
  void playlistId;
  void jpegBase64;
}

// Spotify takes at most 100 songs per request.
const SONGS_PER_REQUEST = 100;

// Sets a playlist's songs to `uris`, in order: the first 100 replace what's
// there (PUT /playlists/{id}/items), the rest are added in 100s (POST).
// "not-found" when Spotify says the playlist is gone (404 on the replace).
export async function replacePlaylistSongs(userToken: string, playlistId: string, uris: string[]): Promise<"ok" | "not-found"> {
  const url = `${API}/playlists/${encodeURIComponent(playlistId)}/items`;
  const replaced = await sendJson(url, userToken, "PUT", { uris: uris.slice(0, SONGS_PER_REQUEST) });
  if (replaced.status === 404) {
    await replaced.body?.cancel();
    return "not-found";
  }
  if (!replaced.ok) throw new SpotifyError("Setting a Spotify playlist's songs failed", replaced.status, await readBody(replaced));
  await replaced.body?.cancel();
  for (let from = SONGS_PER_REQUEST; from < uris.length; from += SONGS_PER_REQUEST) {
    const added = await sendJson(url, userToken, "POST", { uris: uris.slice(from, from + SONGS_PER_REQUEST) });
    if (!added.ok) throw new SpotifyError("Adding songs to a Spotify playlist failed", added.status, await readBody(added));
    await added.body?.cancel();
  }
  return "ok";
}

// Whether a playlist is still in the person's library (deleting your own
// playlist in Spotify only unfollows it, so it can still be changed).
export async function isPlaylistInLibrary(userToken: string, playlistId: string): Promise<boolean> {
  const params = new URLSearchParams({ uris: `spotify:playlist:${playlistId}` });
  const data = await getJson<unknown>(`${API}/me/library/contains?${params}`, userToken, "Spotify's library check failed");
  return Array.isArray(data) && data[0] === true;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
