// Playing a search result's preview before it's picked
// (src/app/api/previews/song/[id]/route.ts). Search results come from
// Spotify, which has no previews, so this route looks the song's previews up
// with the person's own Spotify connection (findPreviewsFor) and sends the
// browser to Apple's (?from=itunes) or a fresh Deezer one (?from=deezer).
// Logged-in people only. Someone not connected gets "not found", even when
// another person's lookup of the same song is kept on the server.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/previews/song/[id]/route";
import { SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { signIn, signOut, testUser } from "../support/user";

const mocks = vi.hoisted(() => ({ findPreviews: vi.fn(), getFreshDeezerPreviewUrl: vi.fn() }));
vi.mock("@/features/spotify/lookups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/spotify/lookups")>()),
  findPreviewsFor: mocks.findPreviews,
}));
vi.mock("@/lib/music/providers/deezer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/providers/deezer")>()),
  getFreshDeezerPreviewUrl: mocks.getFreshDeezerPreviewUrl,
}));

const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview/a/b/c/brightside.m4a";
const DEEZER = "https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/0/brightside.mp3?hdnea=exp=1";

// The route keeps each song's lookup for 10 minutes, so each test uses its
// own song IDs.
function get(id: string, from?: string) {
  const query = from ? `?from=${from}` : "";
  const request = new NextRequest(`https://radia.test/api/previews/song/${encodeURIComponent(id)}${query}`);
  return GET(request, { params: Promise.resolve({ id }) });
}

const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";
const NOT_FOUND = "There’s no preview for this song.";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mocks.findPreviews.mockReset();
  mocks.getFreshDeezerPreviewUrl.mockReset();
  // Nothing here may reach Spotify, iTunes or Deezer.
  fetchMock = vi.fn(async () => Promise.reject(new Error("No network in unit tests")));
  vi.stubGlobal("fetch", fetchMock);
});

describe("the search result preview route", () => {
  it("refuses logged-out visitors, without looking the song up", async () => {
    signOut();
    mocks.findPreviews.mockResolvedValue({ itunes: ITUNES, deezerId: "3135556" });
    const response = await get("Song1Out", "itunes");
    expect(response.status).toBe(401);
    expect(mocks.findPreviews).not.toHaveBeenCalled();
  });

  it("sends the browser to Apple's preview, and lets it keep that for 10 minutes", async () => {
    mocks.findPreviews.mockResolvedValue({ itunes: ITUNES, deezerId: "3135556" });
    const response = await get("Song2Apple", "itunes");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(ITUNES);
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");
    expect(mocks.findPreviews).toHaveBeenCalledWith(testUser.id, "Song2Apple");
    expect(mocks.getFreshDeezerPreviewUrl).not.toHaveBeenCalled();
  });

  it("with ?from=deezer, sends the browser to a fresh Deezer preview", async () => {
    mocks.findPreviews.mockResolvedValue({ itunes: ITUNES, deezerId: "3135556" });
    mocks.getFreshDeezerPreviewUrl.mockResolvedValue(DEEZER);
    const response = await get("Song3Deezer", "deezer");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(DEEZER);
    expect(mocks.getFreshDeezerPreviewUrl).toHaveBeenCalledWith("3135556");
  });

  it("says 'not found' when the song has no preview of the kind asked for, so the button tries the next", async () => {
    mocks.findPreviews.mockResolvedValue({ itunes: null, deezerId: null });
    expect((await get("Song4None", "itunes")).status).toBe(404);
    expect((await get("Song4None", "deezer")).status).toBe(404);
    expect(mocks.getFreshDeezerPreviewUrl).not.toHaveBeenCalled();
  });

  it("says 'not found' when Spotify has no such song, or the lookup fails", async () => {
    mocks.findPreviews.mockResolvedValueOnce(null);
    expect((await get("Song5Missing", "itunes")).status).toBe(404);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.findPreviews.mockRejectedValueOnce(new Error("Spotify is down"));
    expect((await get("Song6Fails", "itunes")).status).toBe(404);
  });

  it("says 'not found' for an ID that isn't a Spotify ID, without looking it up", async () => {
    for (const id of ["../x", "a b", "a-b", "", "x".repeat(65)]) {
      const response = await get(id, "itunes");
      expect(response.status, id).toBe(404);
      expect(response.headers.get("location"), id).toBeNull();
    }
    expect(mocks.findPreviews).not.toHaveBeenCalled();
  });

  it("looks a song up once, so Apple then Deezer (or playing again) doesn't ask iTunes twice", async () => {
    mocks.findPreviews.mockResolvedValue({ itunes: ITUNES, deezerId: "3135556" });
    mocks.getFreshDeezerPreviewUrl.mockResolvedValue(DEEZER);
    for (const from of ["itunes", "deezer", "itunes"]) {
      expect((await get("Song7Twice", from)).status).toBe(302);
    }
    expect(mocks.findPreviews).toHaveBeenCalledTimes(1);
  });

  it("shares a lookup still on its way, so a double tap looks the song up once", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.findPreviews.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const first = get("Song8Together", "itunes");
    const second = get("Song8Together", "itunes");
    finish({ itunes: ITUNES, deezerId: null });
    expect((await first).status).toBe(302);
    expect((await second).status).toBe(302);
    expect(mocks.findPreviews).toHaveBeenCalledTimes(1);
  });

  it("keeps a lookup with no Apple preview for only a minute, as iTunes may just have been busy", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      mocks.findPreviews.mockResolvedValueOnce({ itunes: null, deezerId: "3135556" });
      mocks.getFreshDeezerPreviewUrl.mockResolvedValue(DEEZER);
      expect((await get("Song9Busy", "itunes")).status).toBe(404);
      expect((await get("Song9Busy", "deezer")).status).toBe(302); // the fallback, straight after
      expect(mocks.findPreviews).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(61_000);
      mocks.findPreviews.mockResolvedValueOnce({ itunes: ITUNES, deezerId: "3135556" });
      expect((await get("Song9Busy", "itunes")).status).toBe(302);
      expect(mocks.findPreviews).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't keep a lookup that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.findPreviews.mockRejectedValueOnce(new Error("Spotify is down"));
    expect((await get("Song10Retry", "itunes")).status).toBe(404);
    mocks.findPreviews.mockResolvedValueOnce({ itunes: ITUNES, deezerId: null });
    expect((await get("Song10Retry", "itunes")).status).toBe(302);
  });

  it("says 'not found' to someone not connected to Spotify, asking nobody", async () => {
    mocks.findPreviews.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const from of ["itunes", "deezer"]) {
      const response = await get("Song11NotConnected", from);
      expect(response.status, from).toBe(404);
      expect(await response.json(), from).toEqual({ error: NOT_FOUND });
      expect(response.headers.get("location"), from).toBeNull();
    }
    expect(mocks.findPreviews).toHaveBeenCalledWith(testUser.id, "Song11NotConnected");
    expect(mocks.getFreshDeezerPreviewUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never gives someone not connected a preview from another person's lookup kept on the server", async () => {
    mocks.findPreviews.mockImplementation(async (userId: string) => {
      if (userId === SOMEONE_ELSE) return { itunes: ITUNES, deezerId: "3135556" };
      throw new SpotifyNotConnectedError("not connected");
    });
    mocks.getFreshDeezerPreviewUrl.mockResolvedValue(DEEZER);
    vi.spyOn(console, "error").mockImplementation(() => {});

    // A connected person plays the song, so its lookup is kept.
    signIn({ id: SOMEONE_ELSE });
    expect((await get("Song12Shared", "itunes")).status).toBe(302);
    expect((await get("Song12Shared", "deezer")).status).toBe(302);
    expect(mocks.findPreviews).toHaveBeenCalledTimes(1);
    mocks.getFreshDeezerPreviewUrl.mockClear();

    // Then someone who isn't connected asks for the same song.
    signIn();
    for (const from of ["itunes", "deezer"]) {
      const response = await get("Song12Shared", from);
      expect(response.status, from).toBe(404);
      expect(response.headers.get("location"), from).toBeNull();
    }
    expect(mocks.getFreshDeezerPreviewUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("looks the song up with the signed-in person's own connection", async () => {
    mocks.findPreviews.mockResolvedValue({ itunes: ITUNES, deezerId: null });
    signIn({ id: SOMEONE_ELSE });
    expect((await get("Song13Mine", "itunes")).status).toBe(302);
    expect(mocks.findPreviews.mock.calls).toEqual([[SOMEONE_ELSE, "Song13Mine"]]);
  });
});
