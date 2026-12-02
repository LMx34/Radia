// Talking to Spotify (src/features/pick/spotify.ts), with its answers faked:
// the app's token, song IDs, missing songs and turning Spotify's answer into
// what Radia shows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Spotify = typeof import("@/features/pick/spotify");

// Each test gets a fresh copy, so the saved token never carries over.
async function loadSpotify(): Promise<Spotify> {
  vi.resetModules();
  return import("@/features/pick/spotify");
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
  duration_ms: 222_973,
  ...changes,
});

let fetchMock: ReturnType<typeof vi.fn>;
const urlsFetched = () => fetchMock.mock.calls.map(([url]) => String(url));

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
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("accounts.spotify.com") ? tokenAnswer() : json({ tracks: { items: [] } }),
    );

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
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("accounts") ? tokenAnswer() : json({ tracks: { items: [] } }),
    );
    await spotify.searchTracks("abc");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
  });

  it("fails clearly when the keys are missing", async () => {
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "");
    const spotify = await loadSpotify();
    await expect(spotify.searchTracks("abc")).rejects.toBeInstanceOf(spotify.SpotifyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails clearly when Spotify refuses the keys", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockResolvedValue(json({ error: "invalid_client" }, 400));
    await expect(spotify.searchTracks("abc")).rejects.toMatchObject({ name: "SpotifyError", status: 400 });
  });
});

describe("getTrack", () => {
  it("refuses an ID that isn't letters and digits, without asking Spotify", async () => {
    const spotify = await loadSpotify();
    for (const id of ["", "../me", "abc?market=US", "a b", "x".repeat(65)]) {
      expect(await spotify.getTrack(id), id).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives null for a song Spotify doesn't have", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json({}, 404)));
    expect(await spotify.getTrack("Missing123")).toBeNull();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json({}, 400)));
    expect(await spotify.getTrack("Invalid123")).toBeNull();
  });

  it("throws when Spotify itself is in trouble", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json({}, 503)));
    await expect(spotify.getTrack("Abc123")).rejects.toMatchObject({ status: 503 });
  });

  it("asks for the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json(spotifyTrack())));
    await spotify.getTrack("3n3Ppam7vgaVa1iaRUc9Lp");
    expect(urlsFetched()[1]).toBe("https://api.spotify.com/v1/tracks/3n3Ppam7vgaVa1iaRUc9Lp?market=AU");
  });

  it("turns Spotify's answer into Radia's song", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json(spotifyTrack())));
    expect(await spotify.getTrack("3n3Ppam7vgaVa1iaRUc9Lp")).toEqual({
      id: "3n3Ppam7vgaVa1iaRUc9Lp",
      name: "Mr. Brightside",
      artists: "The Killers, Guest",
      albumName: "Hot Fuss",
      albumArtUrl: "https://i.scdn.co/640",
      albumArtSmallUrl: "https://i.scdn.co/300",
      spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
      durationMs: 222_973,
    });
  });

  it("copes with a song with no artwork or length", async () => {
    const spotify = await loadSpotify();
    const bare = spotifyTrack({ album: { name: "Demo", images: [] }, duration_ms: undefined });
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json(bare)));
    expect(await spotify.getTrack("Abc123")).toMatchObject({ albumArtUrl: null, albumArtSmallUrl: null, durationMs: null });
  });

  it("uses the only cover there is when it's small", async () => {
    const spotify = await loadSpotify();
    const small = spotifyTrack({ album: { name: "Demo", images: [{ url: "https://i.scdn.co/64", width: 64 }] } });
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json(small)));
    expect(await spotify.getTrack("Abc123")).toMatchObject({ albumArtSmallUrl: "https://i.scdn.co/64" });
  });
});

describe("searchTracks", () => {
  it("asks for at most 10 songs from the Australian catalogue", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("accounts") ? tokenAnswer() : json({ tracks: { items: [] } }),
    );
    await spotify.searchTracks("mr brightside & co");
    const url = new URL(urlsFetched()[1]);
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "mr brightside & co", type: "track", market: "AU", limit: "10" });
  });

  it("skips the empty slots Spotify sometimes sends", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("accounts") ? tokenAnswer() : json({ tracks: { items: [null, spotifyTrack(), null] } }),
    );
    expect((await spotify.searchTracks("abc")).map((found) => found.name)).toEqual(["Mr. Brightside"]);
  });

  it("gives nothing when Spotify sends no tracks at all", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json({})));
    expect(await spotify.searchTracks("abc")).toEqual([]);
  });

  it("throws when the search fails", async () => {
    const spotify = await loadSpotify();
    fetchMock.mockImplementation(async (url: string) => (url.includes("accounts") ? tokenAnswer() : json({}, 429)));
    await expect(spotify.searchTracks("abc")).rejects.toMatchObject({ status: 429 });
  });
});
