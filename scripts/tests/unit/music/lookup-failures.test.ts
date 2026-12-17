// The music service with a person's own Spotify token
// (src/lib/music/service.ts): search and getSong pass the token on to the
// catalogue (and nothing when there's none), and a failure's MusicError says
// why (reason): 401 → expired, 429 QUOTA_EXCEEDED → quota, other 429 →
// rate-limited, anything else → error.
import { describe, expect, it, vi } from "vitest";
import { SongDetails } from "@/lib/music/schema";
import { SpotifyError } from "@/lib/music/providers/spotify";
import { MusicError, MusicService, type Catalogue, type CatalogueSong } from "@/lib/music/service";

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

const TOKEN = "PERSON-ACCESS-TOKEN-123";

const song: CatalogueSong = {
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  title: "Mr. Brightside",
  artists: ["The Killers"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: "https://i.scdn.co/image/large", small: "https://i.scdn.co/image/small" },
  spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
  explicit: false,
};

const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/brightside.m4a";

function catalogue(changes: Partial<Catalogue> = {}) {
  return {
    search: vi.fn<Catalogue["search"]>(changes.search ?? (async () => [song])),
    getSong: vi.fn<Catalogue["getSong"]>(changes.getSong ?? (async () => song)),
  };
}

const failingWith = (error: unknown) => async () => {
  throw error;
};

// The failures and the reason each must give.
const FAILURES: [string, unknown, string][] = [
  ["Spotify's 401", new SpotifyError("Spotify search failed", 401, { error: { status: 401, message: "The access token expired" } }), "expired"],
  ["a 429 with error.reason QUOTA_EXCEEDED", new SpotifyError("Spotify search failed", 429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } }), "quota"],
  ["a 429 with reason QUOTA_EXCEEDED", new SpotifyError("Spotify search failed", 429, { reason: "QUOTA_EXCEEDED" }), "quota"],
  ["a 429 without that reason", new SpotifyError("Spotify search failed", 429, { error: { status: 429, message: "API rate limit exceeded" } }), "rate-limited"],
  ["a 429 with no body", new SpotifyError("Spotify search failed", 429, ""), "rate-limited"],
  ["a 429 with another reason", new SpotifyError("Spotify search failed", 429, { error: { reason: "SOMETHING_ELSE" } }), "rate-limited"],
  ["a 403", new SpotifyError("Spotify search failed", 403, { error: { status: 403, message: "Forbidden" } }), "error"],
  ["a 500", new SpotifyError("Spotify search failed", 500, {}), "error"],
  ["a 503", new SpotifyError("Spotify search failed", 503, "Service unavailable"), "error"],
  ["a SpotifyError with no status (missing keys)", new SpotifyError("SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET is missing"), "error"],
  ["a network error", new TypeError("fetch failed"), "error"],
];

describe("search with a person's token", () => {
  it("passes the token on to the catalogue", async () => {
    const source = catalogue();
    const service = new MusicService({ catalogue: source, sources: [] });
    await service.search("killers", { userToken: TOKEN });
    expect(source.search).toHaveBeenCalledTimes(1);
    expect(source.search.mock.calls[0]).toEqual(["killers", TOKEN]);
  });

  it("passes no token without one", async () => {
    const source = catalogue();
    const service = new MusicService({ catalogue: source, sources: [] });
    await service.search("killers");
    await service.search("killers", {});
    await service.search("killers", { userToken: TOKEN });
    expect(source.search.mock.calls.map((call) => call[1])).toEqual([undefined, undefined, TOKEN]);
  });

  it("says why it failed", async () => {
    for (const [label, error, reason] of FAILURES) {
      const service = new MusicService({ catalogue: catalogue({ search: failingWith(error) }), sources: [] });
      const thrown = await rejection(service.search("killers", { userToken: TOKEN }));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
    }
  });

  it("says why it failed with Radia's keys too", async () => {
    for (const [label, error, reason] of FAILURES) {
      const service = new MusicService({ catalogue: catalogue({ search: failingWith(error) }), sources: [] });
      const thrown = await rejection(service.search("killers"));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
    }
  });
});

describe("getSong with a person's token", () => {
  it("passes the token on to the catalogue", async () => {
    const source = catalogue();
    const service = new MusicService({ catalogue: source, sources: [] });
    await service.getSong(song.id, { userToken: TOKEN });
    expect(source.getSong).toHaveBeenCalledTimes(1);
    expect(source.getSong.mock.calls[0]).toEqual([song.id, TOKEN]);
  });

  it("passes the token on alongside the previous details, and still keeps their previews", async () => {
    const source = catalogue();
    const find = vi.fn(async () => null);
    const service = new MusicService({ catalogue: source, sources: [{ name: "itunes", find }] });
    const previous = SongDetails.create({
      spotifyId: song.id,
      title: song.title,
      artists: song.artists,
      album: song.album,
      durationMs: song.durationMs,
      isrc: song.isrc,
      cover: song.cover,
      links: { spotify: song.spotifyUrl, appleMusic: null, deezer: null },
      previews: { itunes: ITUNES, deezerId: null },
      explicit: false,
    });
    const details = await service.getSong(song.id, { previous, userToken: TOKEN });
    expect(source.getSong.mock.calls[0]).toEqual([song.id, TOKEN]);
    expect(details?.previews.itunes).toBe(ITUNES);
    expect(find).not.toHaveBeenCalled();
  });

  it("passes no token without one", async () => {
    const source = catalogue();
    const service = new MusicService({ catalogue: source, sources: [] });
    await service.getSong(song.id);
    await service.getSong(song.id, { previous: null });
    await service.getSong(song.id, { userToken: TOKEN });
    expect(source.getSong.mock.calls.map((call) => call[1])).toEqual([undefined, undefined, TOKEN]);
  });

  it("gives null, not an error, when the catalogue has no such song", async () => {
    const source = catalogue({ getSong: async () => null });
    const service = new MusicService({ catalogue: source, sources: [] });
    expect(await service.getSong("Missing123", { userToken: TOKEN })).toBeNull();
    expect(source.getSong.mock.calls[0]).toEqual(["Missing123", TOKEN]);
  });

  it("says why it failed", async () => {
    for (const [label, error, reason] of FAILURES) {
      const service = new MusicService({ catalogue: catalogue({ getSong: failingWith(error) }), sources: [] });
      const thrown = await rejection(service.getSong(song.id, { userToken: TOKEN }));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
    }
  });

  it("counts an unusable answer from the catalogue as error", async () => {
    const broken: CatalogueSong = { ...song, spotifyUrl: "http://example.com/not-spotify" };
    const service = new MusicService({ catalogue: catalogue({ getSong: async () => broken }), sources: [] });
    const thrown = await rejection(service.getSong(song.id, { userToken: TOKEN }));
    expect(thrown).toBeInstanceOf(MusicError);
    expect((thrown as MusicError | undefined)?.reason).toBe("error");
  });
});
