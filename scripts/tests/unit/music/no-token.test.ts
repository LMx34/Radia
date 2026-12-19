// The real music service (src/lib/music/service.ts with Spotify, iTunes and
// Deezer behind it) asked without a person's own Spotify token: search,
// getSong and findPreviews each fail with a MusicError and make no network
// request at all, even with Radia's old keys (SPOTIFY_CLIENT_ID and
// SPOTIFY_CLIENT_SECRET) still set. fetch is a spy that would answer.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Service = typeof import("@/lib/music/service");

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

// A fresh copy each time, so nothing Spotify gave earlier is kept.
async function loadService(): Promise<Service> {
  vi.resetModules();
  return import("@/lib/music/service");
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const TRACK = {
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  name: "Mr. Brightside",
  artists: [{ name: "The Killers" }],
  album: { name: "Hot Fuss", images: [{ url: "https://i.scdn.co/640", width: 640 }] },
  external_urls: { spotify: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp" },
  external_ids: { isrc: "USIR20400274" },
  duration_ms: 222_973,
  explicit: false,
};

let fetchMock: ReturnType<typeof vi.fn>;

// Every address would answer, so only the service itself can stop a request.
beforeEach(() => {
  vi.stubEnv("SPOTIFY_CLIENT_ID", "old-radia-id");
  vi.stubEnv("SPOTIFY_CLIENT_SECRET", "old-radia-secret");
  fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) return json({ access_token: "app-token", expires_in: 3600 });
    if (url.includes("api.spotify.com/v1/search")) return json({ tracks: { items: [TRACK] } });
    if (url.includes("api.spotify.com/v1/tracks/")) return json(TRACK);
    return json({ results: [], data: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// No token at all, and an empty one.
const WITHOUT = [
  ["no token", {} as { userToken: string }],
  ["an empty token", { userToken: "" }],
] as const;

describe("the music service without a person's token", () => {
  it("refuses a search with a MusicError, making no request", async () => {
    const { music, MusicError } = await loadService();
    for (const [label, options] of WITHOUT) {
      expect(await rejection(music.search("killers", options)), label).toBeInstanceOf(MusicError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a song's details with a MusicError, making no request", async () => {
    const { music, MusicError } = await loadService();
    for (const [label, options] of WITHOUT) {
      expect(await rejection(music.getSong("3n3Ppam7vgaVa1iaRUc9Lp", options)), label).toBeInstanceOf(MusicError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a search result's previews with a MusicError, asking neither Spotify, iTunes nor Deezer", async () => {
    const { music, MusicError } = await loadService();
    for (const [label, options] of WITHOUT) {
      expect(await rejection(music.findPreviews("3n3Ppam7vgaVa1iaRUc9Lp", options)), label).toBeInstanceOf(MusicError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
