// Spotify as the catalogue, asked with a person's own access token
// (spotifyCatalogue in src/lib/music/providers/spotify.ts): the token is the
// Bearer token and Radia's own token is never fetched, even with Radia's old
// keys set. Spotify's answers are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Spotify = typeof import("@/lib/music/providers/spotify");

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

// Each test gets a fresh copy, so Radia's saved token never carries over.
async function loadSpotify(): Promise<Spotify> {
  vi.resetModules();
  return import("@/lib/music/providers/spotify");
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const USER_TOKEN = "PERSON-ACCESS-TOKEN-123";
const APP_TOKEN = "app-token-1";

const spotifyTrack = (changes: Record<string, unknown> = {}) => ({
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  name: "Mr. Brightside",
  artists: [{ name: "The Killers" }],
  album: {
    name: "Hot Fuss",
    images: [
      { url: "https://i.scdn.co/640", width: 640 },
      { url: "https://i.scdn.co/300", width: 300 },
    ],
  },
  external_urls: { spotify: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp" },
  external_ids: { isrc: "USIR20400274" },
  duration_ms: 222_973,
  explicit: false,
  ...changes,
});

let fetchMock: ReturnType<typeof vi.fn>;

// Every request made, with its address and Authorization header.
function requests(): { url: string; authorization: string | null }[] {
  return fetchMock.mock.calls.map(([input, init]) => {
    const headers = new Headers((init as RequestInit | undefined)?.headers);
    return { url: String(input), authorization: headers.get("authorization") };
  });
}
const tokenRequests = () => requests().filter((request) => request.url.includes("accounts.spotify.com"));
const apiRequests = () => requests().filter((request) => request.url.includes("api.spotify.com"));

// Spotify's token endpoint (which should never be asked) answers with APP_TOKEN, and the Web API with `body`
// (or `status`).
function spotifyAnswers(body: unknown, status = 200) {
  fetchMock.mockImplementation(async (url: string) =>
    String(url).includes("accounts.spotify.com")
      ? json({ access_token: APP_TOKEN, expires_in: 3600 })
      : json(body, status),
  );
}

beforeEach(() => {
  vi.stubEnv("SPOTIFY_CLIENT_ID", "id");
  vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("searching with a person's token", () => {
  it("sends their token as the Bearer token and never asks for Radia's own token", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack()] } });
    await spotify.spotifyCatalogue.search("killers", USER_TOKEN);
    expect(tokenRequests()).toEqual([]);
    expect(apiRequests().map((request) => request.authorization)).toEqual([`Bearer ${USER_TOKEN}`]);
  });

  it("asks Spotify for songs only (type=track), at most 10 results, market=AU", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [] } });
    await spotify.spotifyCatalogue.search("mr brightside", USER_TOKEN);
    const [search] = apiRequests();
    expect(search, "a search was sent").toBeDefined();
    const url = new URL(search?.url ?? "https://invalid.test");
    expect(url.origin + url.pathname).toBe("https://api.spotify.com/v1/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "mr brightside", type: "track", market: "AU", limit: "10" });
    expect(search?.authorization).toBe(`Bearer ${USER_TOKEN}`);
  });

  it("throws Spotify's status when it refuses the person's token", async () => {
    const spotify = await loadSpotify();
    for (const status of [401, 403, 429, 500, 503]) {
      spotifyAnswers({ error: { status, message: "no" } }, status);
      const error = await rejection(spotify.spotifyCatalogue.search("killers", USER_TOKEN));
      expect(error, String(status)).toEqual(expect.objectContaining({ name: "SpotifyError", status }));
    }
    expect(tokenRequests()).toEqual([]);
  });

  it("keeps Spotify's answer to a 429 as the error's details, so a quota error can be told apart", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ error: { status: 429, message: "Quota exceeded", reason: "QUOTA_EXCEEDED" } }, 429);
    const error = await rejection(spotify.spotifyCatalogue.search("killers", USER_TOKEN));
    expect(error).toEqual(
      expect.objectContaining({ status: 429, details: { error: { status: 429, message: "Quota exceeded", reason: "QUOTA_EXCEEDED" } } }),
    );
    expect(apiRequests().map((request) => request.authorization)).toEqual([`Bearer ${USER_TOKEN}`]);
  });
});

describe("looking a song up with a person's token", () => {
  it("sends their token as the Bearer token, for the Australian catalogue, without Radia's token", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    const song = await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", USER_TOKEN);
    expect(song?.id).toBe("3n3Ppam7vgaVa1iaRUc9Lp");
    expect(tokenRequests()).toEqual([]);
    expect(apiRequests()).toEqual([
      { url: "https://api.spotify.com/v1/tracks/3n3Ppam7vgaVa1iaRUc9Lp?market=AU", authorization: `Bearer ${USER_TOKEN}` },
    ]);
  });

  it("gives null for a song Spotify doesn't have (404 or 400), not an error", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 404);
    expect(await spotify.spotifyCatalogue.getSong("Missing123", USER_TOKEN)).toBeNull();
    spotifyAnswers({}, 400);
    expect(await spotify.spotifyCatalogue.getSong("Invalid123", USER_TOKEN)).toBeNull();
    expect(apiRequests().map((request) => request.authorization)).toEqual([`Bearer ${USER_TOKEN}`, `Bearer ${USER_TOKEN}`]);
  });

  it("throws Spotify's status when it refuses the person's token", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ error: { status: 401, message: "The access token expired" } }, 401);
    expect(await rejection(spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN))).toEqual(
      expect.objectContaining({ name: "SpotifyError", status: 401 }),
    );
    expect(apiRequests().map((request) => request.authorization)).toEqual([`Bearer ${USER_TOKEN}`]);
    expect(tokenRequests()).toEqual([]);
  });
});
