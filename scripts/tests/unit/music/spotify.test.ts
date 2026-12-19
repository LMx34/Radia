// Talking to Spotify (src/lib/music/providers/spotify.ts), with its answers
// faked: Spotify as the music catalogue, always asked with a person's own
// access token (Radia's own keys are never used, even when they're set),
// song IDs, missing songs, and turning Spotify's answer into Radia's song
// (with its ISRC).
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

// Each test gets a fresh copy, so nothing carries over between tests.
async function loadSpotify(): Promise<Spotify> {
  vi.resetModules();
  return import("@/lib/music/providers/spotify");
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const tokenAnswer = (token = "token-1", expiresIn = 3600) => json({ access_token: token, expires_in: expiresIn });

const USER_TOKEN = "PERSON-ACCESS-TOKEN-123";

const spotifyTrack = (changes: Record<string, unknown> = {}) => ({
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  name: "Mr. Brightside",
  artists: [{ name: "The Killers" }, { name: "Guest" }],
  album: {
    name: "Hot Fuss",
    images: [
      { url: "https://i.scdn.co/640", width: 640 },
      { url: "https://i.scdn.co/300", width: 300 },
      { url: "https://i.scdn.co/64", width: 64 },
    ],
  },
  external_urls: { spotify: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp" },
  external_ids: { isrc: "USIR20400274" },
  duration_ms: 222_973,
  explicit: false,
  ...changes,
});

let fetchMock: ReturnType<typeof vi.fn>;
const urlsFetched = () => fetchMock.mock.calls.map(([url]) => String(url));

// Spotify answers a token request (which should never come), and `body` (or
// `status`) for the rest.
function spotifyAnswers(body: unknown, status = 200) {
  fetchMock.mockImplementation(async (url: string) =>
    String(url).includes("accounts.spotify.com") ? tokenAnswer() : json(body, status),
  );
}

// Radia's old keys are set, to show they're never used.
beforeEach(() => {
  vi.stubEnv("SPOTIFY_CLIENT_ID", "id");
  vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("without a person's token", () => {
  it("refuses to search, asking nobody, even with Radia's old keys set", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack()] } });
    for (const token of [undefined, ""]) {
      const error = await rejection(spotify.spotifyCatalogue.search("killers", token as unknown as string));
      expect(error, JSON.stringify(token)).toBeInstanceOf(Error);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses to look a song up, asking nobody, even with Radia's old keys set", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    for (const token of [undefined, ""]) {
      const error = await rejection(spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", token as unknown as string));
      expect(error, JSON.stringify(token)).toBeInstanceOf(Error);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no longer offers searchTracks or getTrack, which used Radia's keys", async () => {
    const spotify = (await loadSpotify()) as unknown as Record<string, unknown>;
    expect(spotify.searchTracks).toBeUndefined();
    expect(spotify.getTrack).toBeUndefined();
  });
});

describe("getTrack", () => {
  it("refuses an ID that isn't letters and digits, without asking Spotify", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    for (const id of ["", "../me", "abc?market=US", "a b", "x".repeat(65)]) {
      expect(await spotify.spotifyCatalogue.getSong(id, USER_TOKEN), id).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    // A proper ID is looked up.
    expect(await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", USER_TOKEN)).not.toBeNull();
  });

  it("gives null for a song Spotify doesn't have", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 404);
    expect(await spotify.spotifyCatalogue.getSong("Missing123", USER_TOKEN)).toBeNull();
    spotifyAnswers({}, 400);
    expect(await spotify.spotifyCatalogue.getSong("Invalid123", USER_TOKEN)).toBeNull();
    expect(urlsFetched().filter((url) => url.includes("api.spotify.com/v1/tracks/"))).toHaveLength(2);
  });

  it("throws when Spotify itself is in trouble", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 503);
    expect(await rejection(spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN))).toEqual(expect.objectContaining({ status: 503 }));
  });

  it("asks for the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", USER_TOKEN);
    expect(urlsFetched()).toEqual(["https://api.spotify.com/v1/tracks/3n3Ppam7vgaVa1iaRUc9Lp?market=AU"]);
  });

  it("has no ISRC when Spotify doesn't give one", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ external_ids: undefined }));
    expect(await spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN)).toEqual(
      expect.objectContaining({ id: "3n3Ppam7vgaVa1iaRUc9Lp", isrc: null }),
    );
    spotifyAnswers(spotifyTrack({ external_ids: {} }));
    expect(await spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN)).toEqual(
      expect.objectContaining({ id: "3n3Ppam7vgaVa1iaRUc9Lp", isrc: null }),
    );
  });

  it("copes with a song with no artwork or length", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ album: { name: "Demo", images: [] }, duration_ms: undefined }));
    expect(await spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN)).toEqual(expect.objectContaining({ cover: null, durationMs: null }));
  });

  it("uses the only cover there is when it's small", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ album: { name: "Demo", images: [{ url: "https://i.scdn.co/64", width: 64 }] } }));
    expect(await spotify.spotifyCatalogue.getSong("Abc123", USER_TOKEN)).toEqual(
      expect.objectContaining({ cover: { large: "https://i.scdn.co/64", small: "https://i.scdn.co/64" } }),
    );
  });
});

describe("searchTracks", () => {
  it("asks for at most 10 songs from the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [] } });
    await spotify.spotifyCatalogue.search("mr brightside & co", USER_TOKEN);
    expect(urlsFetched()).toHaveLength(1);
    const url = new URL(urlsFetched()[0] ?? "https://nothing.invalid/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "mr brightside & co", type: "track", market: "AU", limit: "10" });
  });

  it("skips the empty slots Spotify sometimes sends", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [null, spotifyTrack(), null] } });
    expect((await spotify.spotifyCatalogue.search("abc", USER_TOKEN)).map((found) => found.title)).toEqual(["Mr. Brightside"]);
  });

  it("gives nothing when Spotify sends no tracks at all", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({});
    expect(await spotify.spotifyCatalogue.search("abc", USER_TOKEN)).toEqual([]);
    expect(urlsFetched().some((url) => url.startsWith("https://api.spotify.com/v1/search?"))).toBe(true);
  });

  it("throws when the search fails", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 429);
    expect(await rejection(spotify.spotifyCatalogue.search("abc", USER_TOKEN))).toEqual(expect.objectContaining({ status: 429 }));
  });
});

describe("Spotify as the catalogue", () => {
  const catalogueSong = {
    id: "3n3Ppam7vgaVa1iaRUc9Lp",
    title: "Mr. Brightside",
    artists: ["The Killers", "Guest"],
    album: "Hot Fuss",
    durationMs: 222_973,
    isrc: "USIR20400274",
    cover: { large: "https://i.scdn.co/640", small: "https://i.scdn.co/300" },
    spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
    explicit: false,
  };

  it("gives a song in the catalogue's terms", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    expect(await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", USER_TOKEN)).toEqual(catalogueSong);
  });

  it("gives null for a song Spotify doesn't have", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 404);
    expect(await spotify.spotifyCatalogue.getSong("Missing123", USER_TOKEN)).toBeNull();
    expect(urlsFetched().some((url) => url.includes("api.spotify.com/v1/tracks/Missing123"))).toBe(true);
  });

  it("searches in the catalogue's terms", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack()] } });
    expect(await spotify.spotifyCatalogue.search("killers", USER_TOKEN)).toEqual([catalogueSong]);
  });

  it("says whether Spotify marks a song explicit, in search and for one song", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack({ explicit: true }), spotifyTrack({ id: "Clean1", explicit: false })] } });
    expect((await spotify.spotifyCatalogue.search("humble", USER_TOKEN)).map((song) => song.explicit)).toEqual([true, false]);
    spotifyAnswers(spotifyTrack({ explicit: true }));
    expect((await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp", USER_TOKEN))?.explicit).toBe(true);
  });

  it("doesn't know when Spotify doesn't say, or says something odd", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack({ explicit: undefined }), spotifyTrack({ id: "Odd1", explicit: "yes" })] } });
    expect((await spotify.spotifyCatalogue.search("humble", USER_TOKEN)).map((song) => song.explicit)).toEqual([null, null]);
  });
});
