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

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
