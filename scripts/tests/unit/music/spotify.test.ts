// Talking to Spotify (src/lib/music/providers/spotify.ts), with its answers
// faked: the app's token, song IDs, missing songs, turning Spotify's answer
// into Radia's song (with its ISRC), and Spotify as the music catalogue.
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

// Each test gets a fresh copy, so the saved token never carries over.
async function loadSpotify(): Promise<Spotify> {
  vi.resetModules();
  return import("@/lib/music/providers/spotify");
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const tokenAnswer = (token = "token-1", expiresIn = 3600) => json({ access_token: token, expires_in: expiresIn });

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

// Spotify answers the token request, and `body` (or `status`) for the rest.
function spotifyAnswers(body: unknown, status = 200) {
  fetchMock.mockImplementation(async (url: string) =>
    String(url).includes("accounts.spotify.com") ? tokenAnswer() : json(body, status),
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

describe("the app's Spotify token", () => {
  it("is fetched once and reused until just before it runs out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse("2026-12-02T00:00:00Z"));
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [] } });

    await spotify.searchTracks("one");
    await spotify.searchTracks("two");
    expect(urlsFetched().filter((url) => url.includes("accounts")).length).toBe(1);

    // 59 minutes on (a minute before it runs out), it's renewed.
    vi.setSystemTime(Date.parse("2026-12-02T00:59:01Z"));
    await spotify.searchTracks("three");
    expect(urlsFetched().filter((url) => url.includes("accounts")).length).toBe(2);
  });

  it("is asked for with the app's keys", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [] } });
    await spotify.searchTracks("abc");
    const [, init] = (fetchMock.mock.calls[0] ?? []) as [string?, RequestInit?];
    expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBe(
      `Basic ${Buffer.from("id:secret").toString("base64")}`,
    );
  });

  it("fails clearly when the keys are missing", async () => {
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "");
    const spotify = await loadSpotify();
    expect(await rejection(spotify.searchTracks("abc"))).toBeInstanceOf(spotify.SpotifyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails clearly when Spotify refuses the keys", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockResolvedValue(json({ error: "invalid_client" }, 400));
    expect(await rejection(spotify.searchTracks("abc"))).toEqual(expect.objectContaining({ name: "SpotifyError", status: 400 }));
  });
});

describe("getTrack", () => {
  it("refuses an ID that isn't letters and digits, without asking Spotify", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    for (const id of ["", "../me", "abc?market=US", "a b", "x".repeat(65)]) {
      expect(await spotify.getTrack(id), id).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    // A proper ID is looked up.
    expect(await spotify.getTrack("3n3Ppam7vgaVa1iaRUc9Lp")).not.toBeNull();
  });

  it("gives null for a song Spotify doesn't have", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 404);
    expect(await spotify.getTrack("Missing123")).toBeNull();
    spotifyAnswers({}, 400);
    expect(await spotify.getTrack("Invalid123")).toBeNull();
    expect(urlsFetched().filter((url) => url.includes("api.spotify.com/v1/tracks/"))).toHaveLength(2);
  });

  it("throws when Spotify itself is in trouble", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 503);
    expect(await rejection(spotify.getTrack("Abc123"))).toEqual(expect.objectContaining({ status: 503 }));
  });

  it("asks for the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    await spotify.getTrack("3n3Ppam7vgaVa1iaRUc9Lp");
    expect(urlsFetched()[1]).toBe("https://api.spotify.com/v1/tracks/3n3Ppam7vgaVa1iaRUc9Lp?market=AU");
  });

  it("turns Spotify's answer into Radia's song, with its ISRC", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack());
    expect(await spotify.getTrack("3n3Ppam7vgaVa1iaRUc9Lp")).toEqual({
      id: "3n3Ppam7vgaVa1iaRUc9Lp",
      name: "Mr. Brightside",
      artists: "The Killers, Guest",
      albumName: "Hot Fuss",
      albumArtUrl: "https://i.scdn.co/640",
      albumArtSmallUrl: "https://i.scdn.co/300",
      spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
      durationMs: 222_973,
      isrc: "USIR20400274",
    });
  });

  it("has no ISRC when Spotify doesn't give one", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ external_ids: undefined }));
    expect(await spotify.getTrack("Abc123")).toEqual(expect.objectContaining({ id: "3n3Ppam7vgaVa1iaRUc9Lp", isrc: null }));
    spotifyAnswers(spotifyTrack({ external_ids: {} }));
    expect(await spotify.getTrack("Abc123")).toEqual(expect.objectContaining({ id: "3n3Ppam7vgaVa1iaRUc9Lp", isrc: null }));
  });

  it("copes with a song with no artwork or length", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ album: { name: "Demo", images: [] }, duration_ms: undefined }));
    expect(await spotify.getTrack("Abc123")).toEqual(
      expect.objectContaining({ albumArtUrl: null, albumArtSmallUrl: null, durationMs: null }),
    );
  });

  it("uses the only cover there is when it's small", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers(spotifyTrack({ album: { name: "Demo", images: [{ url: "https://i.scdn.co/64", width: 64 }] } }));
    expect(await spotify.getTrack("Abc123")).toEqual(expect.objectContaining({ albumArtSmallUrl: "https://i.scdn.co/64" }));
  });
});

describe("searchTracks", () => {
  it("asks for at most 10 songs from the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [] } });
    await spotify.searchTracks("mr brightside & co");
    const url = new URL(urlsFetched()[1] ?? "https://nothing.invalid/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "mr brightside & co", type: "track", market: "AU", limit: "10" });
  });

  it("skips the empty slots Spotify sometimes sends", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [null, spotifyTrack(), null] } });
    expect((await spotify.searchTracks("abc")).map((found) => found.name)).toEqual(["Mr. Brightside"]);
  });

  it("gives nothing when Spotify sends no tracks at all", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({});
    expect(await spotify.searchTracks("abc")).toEqual([]);
    expect(urlsFetched().some((url) => url.startsWith("https://api.spotify.com/v1/search?"))).toBe(true);
  });

  it("throws when the search fails", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 429);
    expect(await rejection(spotify.searchTracks("abc"))).toEqual(expect.objectContaining({ status: 429 }));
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
    expect(await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp")).toEqual(catalogueSong);
  });

  it("gives null for a song Spotify doesn't have", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({}, 404);
    expect(await spotify.spotifyCatalogue.getSong("Missing123")).toBeNull();
    expect(urlsFetched().some((url) => url.includes("api.spotify.com/v1/tracks/Missing123"))).toBe(true);
  });

  it("searches in the catalogue's terms", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack()] } });
    expect(await spotify.spotifyCatalogue.search("killers")).toEqual([catalogueSong]);
  });

  it("says whether Spotify marks a song explicit, in search and for one song", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack({ explicit: true }), spotifyTrack({ id: "Clean1", explicit: false })] } });
    expect((await spotify.spotifyCatalogue.search("humble")).map((song) => song.explicit)).toEqual([true, false]);
    spotifyAnswers(spotifyTrack({ explicit: true }));
    expect((await spotify.spotifyCatalogue.getSong("3n3Ppam7vgaVa1iaRUc9Lp"))?.explicit).toBe(true);
  });

  it("doesn't know when Spotify doesn't say, or says something odd", async () => {
    const spotify = await loadSpotify();
    spotifyAnswers({ tracks: { items: [spotifyTrack({ explicit: undefined }), spotifyTrack({ id: "Odd1", explicit: "yes" })] } });
    expect((await spotify.spotifyCatalogue.search("humble")).map((song) => song.explicit)).toEqual([null, null]);
  });
});
