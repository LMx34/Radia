// Finding a song on Apple's iTunes Search API (src/lib/music/providers/itunes.ts),
// with iTunes faked: which stores are asked, the preview and Apple Music
// link it gives, the addresses it refuses, and failures.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findOnItunes, itunesSource } from "@/lib/music/providers/itunes";
import type { CatalogueSong } from "@/lib/music/service";

const preview = (name: string) => `https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/${name}.m4a`;
const appleMusic = (name: string) => `https://music.apple.com/au/album/${name}/1?i=2`;

const itunesSong = (name: string, changes: Record<string, unknown> = {}) => ({
  trackName: "Mr. Brightside",
  artistName: "The Killers",
  trackTimeMillis: 222_973,
  previewUrl: preview(name),
  trackViewUrl: appleMusic(name),
  ...changes,
});

const brightside = { title: "Mr. Brightside", artists: "The Killers", durationMs: 222_973 };

let fetchMock: ReturnType<typeof vi.fn>;
const storesAsked = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("country"));

// A pretend iTunes that answers each store with its own results.
function itunesWith(byStore: Record<string, unknown[]>) {
  fetchMock.mockImplementation(async (url: string) => {
    const results = byStore[new URL(String(url)).searchParams.get("country") ?? ""] ?? [];
    return new Response(JSON.stringify({ resultCount: results.length, results }), { status: 200 });
  });
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

describe("findOnItunes", () => {
  it("gives the matched song's preview and Apple Music link", async () => {
    itunesWith({ AU: [itunesSong("hot-fuss")] });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: preview("hot-fuss"), appleMusicUrl: appleMusic("hot-fuss") });
  });

  it("asks iTunes' search, in the Australian store first", async () => {
    itunesWith({ AU: [itunesSong("au")] });
    await findOnItunes(brightside);
    expect(String(fetchMock.mock.calls[0]?.[0] ?? "")).toMatch(/^https:\/\/itunes\.apple\.com\/search\?/);
    expect(storesAsked()).toEqual(["AU"]);
  });

  it("tries the US store when the Australian one has no match", async () => {
    itunesWith({ US: [itunesSong("us")] });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: preview("us"), appleMusicUrl: appleMusic("us") });
    expect(storesAsked()).toEqual(["AU", "US"]);
  });

  it("picks the right song with the shared matching rules", async () => {
    itunesWith({
      AU: [
        itunesSong("cover", { artistName: "Someone Else" }),
        itunesSong("extended", { trackTimeMillis: 400_000 }),
        itunesSong("other-length", { trackTimeMillis: 230_000 }),
        itunesSong("same-length"),
      ],
    });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: preview("same-length"), appleMusicUrl: appleMusic("same-length") });
  });

  it("gives null when neither store has a match", async () => {
    itunesWith({ AU: [itunesSong("cover", { artistName: "Someone Else" })] });
    expect(await findOnItunes(brightside)).toBeNull();
    expect(storesAsked()).toEqual(["AU", "US"]);
  });

  it("drops a preview that isn't on Apple's preview server, keeping the Apple Music link", async () => {
    itunesWith({ AU: [itunesSong("x", { previewUrl: "https://example.com/brightside.m4a" })] });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: null, appleMusicUrl: appleMusic("x") });
  });

  it("drops a preview address over 1000 characters", async () => {
    const long = `https://audio-ssl.itunes.apple.com/${"a".repeat(1000)}.m4a`;
    itunesWith({ AU: [itunesSong("x", { previewUrl: long })] });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: null, appleMusicUrl: appleMusic("x") });
  });

  it("drops an Apple Music link that isn't on Apple's music sites, keeping the preview", async () => {
    itunesWith({ AU: [itunesSong("x", { trackViewUrl: "https://evil.example.com/album/1" })] });
    expect(await findOnItunes(brightside)).toEqual({ previewUrl: preview("x"), appleMusicUrl: null });
  });

  it("gives null, without throwing, when iTunes can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await findOnItunes(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("gives null, without throwing, when iTunes answers with an error", async () => {
    fetchMock.mockImplementation(async () => new Response("busy", { status: 503 }));
    expect(await findOnItunes(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("gives up on a slow answer and gives null", async () => {
    // Each request carries a time limit; when it runs out, fetch rejects.
    fetchMock.mockImplementation(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    expect(await findOnItunes(brightside)).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit | undefined][]) {
      expect(init?.signal, "the request has a time limit").toBeInstanceOf(AbortSignal);
    }
  });
});

describe("the iTunes source", () => {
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

  it("gives the iTunes preview and the Apple Music link", async () => {
    itunesWith({ AU: [itunesSong("hot-fuss")] });
    expect(await itunesSource.find(song)).toMatchObject({
      previews: { itunes: preview("hot-fuss") },
      links: { appleMusic: appleMusic("hot-fuss") },
    });
  });
});
