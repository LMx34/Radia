// Finding a song on Deezer (src/lib/music/providers/deezer.ts), with Deezer
// faked: the ISRC lookup and the search behind it, what it gives as a
// source, and fetching a fresh preview address at playback.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deezerSource, findOnDeezer, getFreshDeezerPreviewUrl } from "@/lib/music/providers/deezer";
import type { CatalogueSong } from "@/lib/music/service";

const PREVIEW = "https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/0/brightside.mp3?hdnea=exp=1";

const deezerTrack = (changes: Record<string, unknown> = {}) => ({
  id: 3135556,
  title: "Mr. Brightside",
  duration: 222, // seconds
  preview: PREVIEW,
  link: "https://www.deezer.com/track/3135556",
  artist: { id: 1, name: "The Killers" },
  ...changes,
});

const NOT_FOUND = { error: { type: "DataException", message: "no data", code: 800 } };

const brightside = { title: "Mr. Brightside", artists: "The Killers", durationMs: 222_973 };

let fetchMock: ReturnType<typeof vi.fn>;
const urlsFetched = () => fetchMock.mock.calls.map(([url]) => String(url));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// A pretend Deezer: `isrc` answers the ISRC lookup, `search` the search.
function deezerWith({ isrc = NOT_FOUND, search = [] as unknown[] }: { isrc?: unknown; search?: unknown[] }) {
  fetchMock.mockImplementation(async (url: string) => {
    const address = String(url);
    if (address.startsWith("https://api.deezer.com/track/isrc:")) return json(isrc);
    if (address.startsWith("https://api.deezer.com/search")) return json({ data: search, total: search.length });
    return json(NOT_FOUND);
  });
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

describe("findOnDeezer", () => {
  it("looks the song up by its ISRC first, and stops there when it matches", async () => {
    deezerWith({ isrc: deezerTrack() });
    expect(await findOnDeezer({ ...brightside, isrc: "USIR20400274" })).toEqual({
      deezerId: "3135556",
      deezerUrl: "https://www.deezer.com/track/3135556",
      hasPreview: true,
    });
    expect(urlsFetched()).toEqual(["https://api.deezer.com/track/isrc:USIR20400274"]);
  });

  it("searches instead when the ISRC gives a different song", async () => {
    deezerWith({
      isrc: deezerTrack({ id: 1, title: "Something Else Entirely", artist: { name: "Another Band" } }),
      search: [deezerTrack({ id: 42 })],
    });
    expect(await findOnDeezer({ ...brightside, isrc: "USIR20400274" })).toMatchObject({ deezerId: "42" });
    expect(urlsFetched()[0]).toBe("https://api.deezer.com/track/isrc:USIR20400274");
    expect(urlsFetched()[1]).toMatch(/^https:\/\/api\.deezer\.com\/search\?/);
  });

  it("searches instead when Deezer doesn't know the ISRC", async () => {
    deezerWith({ isrc: NOT_FOUND, search: [deezerTrack({ id: 42 })] });
    expect(await findOnDeezer({ ...brightside, isrc: "USIR20400274" })).toMatchObject({ deezerId: "42" });
  });

  it("goes straight to the search without an ISRC, asking by artist and track", async () => {
    deezerWith({ search: [deezerTrack()] });
    expect(await findOnDeezer({ ...brightside, isrc: null })).toMatchObject({ deezerId: "3135556" });
    expect(urlsFetched()).toHaveLength(1);
    const q = new URL(urlsFetched()[0]).searchParams.get("q") ?? "";
    expect(q).toMatch(/artist:"[^"]*The Killers[^"]*"/);
    expect(q).toMatch(/track:"[^"]*Mr\. Brightside[^"]*"/);
  });

  it("picks from the search with the shared rules, reading Deezer's length in seconds", async () => {
    deezerWith({
      search: [
        deezerTrack({ id: 1, artist: { name: "Karaoke Stars" } }),
        deezerTrack({ id: 2, duration: 400 }),
        deezerTrack({ id: 3, duration: 230 }),
        deezerTrack({ id: 4, duration: 223 }),
      ],
    });
    expect(await findOnDeezer(brightside)).toMatchObject({ deezerId: "4" });
  });

  it("says whether the track has a preview", async () => {
    deezerWith({ search: [deezerTrack({ preview: "" })] });
    expect(await findOnDeezer(brightside)).toEqual({
      deezerId: "3135556",
      deezerUrl: "https://www.deezer.com/track/3135556",
      hasPreview: false,
    });
    deezerWith({ search: [deezerTrack({ preview: undefined })] });
    expect(await findOnDeezer(brightside)).toMatchObject({ hasPreview: false });
  });

  it("gives null when nothing matches", async () => {
    deezerWith({ search: [deezerTrack({ artist: { name: "Karaoke Stars" } })] });
    expect(await findOnDeezer(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("gives null, without throwing, when Deezer can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await findOnDeezer({ ...brightside, isrc: "USIR20400274" })).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("gives null, without throwing, when Deezer answers with an error", async () => {
    fetchMock.mockImplementation(async () => new Response("busy", { status: 503 }));
    expect(await findOnDeezer(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("gives up on a slow answer and gives null", async () => {
    fetchMock.mockImplementation(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    expect(await findOnDeezer(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit | undefined][]) {
      expect(init?.signal, "the request has a time limit").toBeInstanceOf(AbortSignal);
    }
  });
});

describe("the Deezer source", () => {
  const song: CatalogueSong = {
    id: "3n3Ppam7vgaVa1iaRUc9Lp",
    title: "Mr. Brightside",
    artists: ["The Killers"],
    album: "Hot Fuss",
    durationMs: 222_973,
    isrc: "USIR20400274",
    cover: null,
    spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
    explicit: false,
  };

  it("gives the Deezer ID as a preview, and the Deezer link, when the track has a preview", async () => {
    deezerWith({ isrc: deezerTrack() });
    expect(await deezerSource.find(song)).toMatchObject({
      previews: { deezerId: "3135556" },
      links: { deezer: "https://www.deezer.com/track/3135556" },
    });
  });

  it("gives only the link when the track has no preview", async () => {
    deezerWith({ isrc: deezerTrack({ preview: "" }) });
    const found = await deezerSource.find(song);
    expect(found).toMatchObject({ links: { deezer: "https://www.deezer.com/track/3135556" } });
    expect(found?.previews?.deezerId ?? null).toBeNull();
  });

  it("uses the song's ISRC", async () => {
    deezerWith({ isrc: deezerTrack() });
    await deezerSource.find(song);
    expect(urlsFetched()[0]).toBe("https://api.deezer.com/track/isrc:USIR20400274");
  });
});

describe("getFreshDeezerPreviewUrl", () => {
  it("asks Deezer for the track and gives its current preview address", async () => {
    fetchMock.mockResolvedValue(json(deezerTrack()));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBe(PREVIEW);
    expect(urlsFetched()).toEqual(["https://api.deezer.com/track/3135556"]);
  });

  it("gives null for an ID that isn't digits, without asking Deezer", async () => {
    fetchMock.mockResolvedValue(json(deezerTrack()));
    for (const id of ["", "abc", "12a", "../1", "1?x=2", "-1"]) {
      expect(await getFreshDeezerPreviewUrl(id), id).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getFreshDeezerPreviewUrl("3135556")).toBe(PREVIEW);
  });

  it("gives null when Deezer answers with an error", async () => {
    fetchMock.mockResolvedValue(json(NOT_FOUND));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBeNull();
    fetchMock.mockResolvedValue(new Response("busy", { status: 503 }));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives null when the track has no preview", async () => {
    fetchMock.mockResolvedValue(json(deezerTrack({ preview: "" })));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBeNull();
    fetchMock.mockResolvedValue(json(deezerTrack({ preview: undefined })));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives null for a preview that isn't on Deezer's preview servers over https", async () => {
    for (const preview of [
      "http://cdnt-preview.dzcdn.net/api/1/1/x.mp3",
      "https://evil.example.com/x.mp3",
      "https://dzcdn.net.evil.example.com/x.mp3",
      "javascript:alert(1)",
    ]) {
      fetchMock.mockResolvedValue(json(deezerTrack({ preview })));
      expect(await getFreshDeezerPreviewUrl("3135556"), preview).toBeNull();
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("gives null, without throwing, when Deezer can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await getFreshDeezerPreviewUrl("3135556")).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });
});
