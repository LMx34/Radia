// The one place the app asks about songs (src/lib/music/service.ts), with a
// pretend catalogue and pretend preview sources: search, a song's details,
// which source's preview and links win, failures, and reusing what a pick
// already found. Every lookup needs a person's own Spotify token: without
// one, nothing is asked of the catalogue (Spotify) or the sources (iTunes and
// Deezer), and it fails with a MusicError.
import { describe, expect, it, vi } from "vitest";
import { SongDetails } from "@/lib/music/schema";
import {
  MusicError,
  MusicService,
  music,
  type Catalogue,
  type CatalogueSong,
  type MusicSource,
  type SourceResult,
} from "@/lib/music/service";

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

// The default instance's providers, swapped for pretend ones (criterion 13).
const defaults = vi.hoisted(() => ({
  catalogue: { search: vi.fn(), getSong: vi.fn() },
  itunesFind: vi.fn(),
  deezerFind: vi.fn(),
}));
vi.mock("@/lib/music/providers/spotify", () => ({ spotifyCatalogue: defaults.catalogue }));
vi.mock("@/lib/music/providers/itunes", () => ({ itunesSource: { name: "itunes", find: defaults.itunesFind } }));
vi.mock("@/lib/music/providers/deezer", () => ({ deezerSource: { name: "deezer", find: defaults.deezerFind } }));

const TOKEN = "PERSON-ACCESS-TOKEN-123";
const AS_PERSON = { userToken: TOKEN };

const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/brightside.m4a";
const ITUNES_2 = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/other.m4a";
const APPLE = "https://music.apple.com/au/album/hot-fuss/1?i=2";
const APPLE_2 = "https://music.apple.com/us/album/hot-fuss/1?i=3";
const DEEZER = "https://www.deezer.com/track/3135556";
const DEEZER_2 = "https://www.deezer.com/track/999";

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

// A pretend catalogue that has `song`, unless told otherwise.
function catalogue(changes: Partial<Catalogue> = {}) {
  return {
    search: vi.fn<Catalogue["search"]>(changes.search ?? (async () => [song])),
    getSong: vi.fn<Catalogue["getSong"]>(changes.getSong ?? (async () => song)),
  };
}

const itunesFinds = (): SourceResult => ({ previews: { itunes: ITUNES }, links: { appleMusic: APPLE } });
const deezerFinds = (): SourceResult => ({ previews: { deezerId: "3135556" }, links: { deezer: DEEZER } });

type Find = MusicSource["find"];

// A pretend source that finds `result` (or nothing) for any song.
function source(name: string, result: SourceResult | null) {
  return { name, find: vi.fn<Find>(async () => result) };
}

// A pretend source that fails: by throwing straight away, or by rejecting.
function failingSource(name: string, how: "throws" | "rejects") {
  const find: Find =
    how === "throws"
      ? () => {
          throw new Error(`${name} is down`);
        }
      : async () => {
          throw new Error(`${name} timed out`);
        };
  return { name, find: vi.fn<Find>(find) };
}

// What every getSong gives for `song`, apart from the previews and links.
const fromCatalogue = {
  v: 2,
  spotifyId: song.id,
  title: song.title,
  artists: song.artists,
  album: song.album,
  durationMs: song.durationMs,
  isrc: song.isrc,
  cover: song.cover,
  explicit: song.explicit,
};

describe("search", () => {
  it("gives the catalogue's songs as summaries, in the same order", async () => {
    const second: CatalogueSong = { ...song, id: "Second1", title: "Somebody Told Me", artists: ["The Killers", "Guest"], cover: null };
    const service = new MusicService({ catalogue: catalogue({ search: async () => [song, second] }), sources: [] });
    expect(await service.search("killers", AS_PERSON)).toEqual([
      { id: song.id, title: "Mr. Brightside", artists: "The Killers", album: "Hot Fuss", coverSmallUrl: "https://i.scdn.co/image/small", explicit: false },
      { id: "Second1", title: "Somebody Told Me", artists: "The Killers, Guest", album: "Hot Fuss", coverSmallUrl: null, explicit: false },
    ]);
  });

  it("says which results are explicit, and counts one Spotify doesn't mark either way as not explicit", async () => {
    const explicit: CatalogueSong = { ...song, id: "Explicit1", explicit: true };
    const unknown: CatalogueSong = { ...song, id: "Unknown1", explicit: null };
    const service = new MusicService({ catalogue: catalogue({ search: async () => [explicit, song, unknown] }), sources: [] });
    expect((await service.search("killers", AS_PERSON)).map((result) => [result.id, result.explicit])).toEqual([
      ["Explicit1", true],
      [song.id, false],
      ["Unknown1", false],
    ]);
  });

  it("passes the search on to the catalogue", async () => {
    const pretend = catalogue();
    await new MusicService({ catalogue: pretend, sources: [] }).search("mr brightside", AS_PERSON);
    expect(pretend.search).toHaveBeenCalledWith("mr brightside", TOKEN);
  });

  it("throws a MusicError when the catalogue fails", async () => {
    const service = new MusicService({ catalogue: catalogue({ search: async () => Promise.reject(new Error("down")) }), sources: [] });
    expect(await rejection(service.search("killers", AS_PERSON))).toBeInstanceOf(MusicError);
  });
});

describe("getSong", () => {
  it("keeps whether the song is explicit, or that it isn't known", async () => {
    for (const explicit of [true, false, null]) {
      const service = new MusicService({ catalogue: catalogue({ getSong: async () => ({ ...song, explicit }) }), sources: [] });
      const details = await service.getSong(song.id, AS_PERSON);
      expect(details?.explicit).toBe(explicit);
      expect(details?.toJSON().v).toBe(2);
    }
  });

  it("gives null when the catalogue has no such song", async () => {
    const pretend = catalogue({ getSong: async () => null });
    const service = new MusicService({ catalogue: pretend, sources: [] });
    expect(await service.getSong("Missing123", AS_PERSON)).toBeNull();
    expect(pretend.getSong).toHaveBeenCalledWith("Missing123", TOKEN);
  });

  it("throws a MusicError when the catalogue fails", async () => {
    const service = new MusicService({ catalogue: catalogue({ getSong: async () => Promise.reject(new Error("503")) }), sources: [] });
    expect(await rejection(service.getSong(song.id, AS_PERSON))).toBeInstanceOf(MusicError);
  });

  it("gives the catalogue's details with both previews and both links when both sources find the song", async () => {
    const service = new MusicService({ catalogue: catalogue(), sources: [source("itunes", itunesFinds()), source("deezer", deezerFinds())] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toEqual({
      ...fromCatalogue,
      links: { spotify: song.spotifyUrl, appleMusic: APPLE, deezer: DEEZER },
      previews: { itunes: ITUNES, deezerId: "3135556" },
    });
  });

  it("leaves out what no source finds", async () => {
    const service = new MusicService({ catalogue: catalogue(), sources: [source("itunes", itunesFinds()), source("deezer", null)] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toMatchObject({
      links: { spotify: song.spotifyUrl, appleMusic: APPLE, deezer: null },
      previews: { itunes: ITUNES, deezerId: null },
    });
  });

  it("still saves a song neither source has, with no previews or links", async () => {
    const service = new MusicService({ catalogue: catalogue(), sources: [source("itunes", null), source("deezer", {})] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toEqual({
      ...fromCatalogue,
      links: { spotify: song.spotifyUrl, appleMusic: null, deezer: null },
      previews: { itunes: null, deezerId: null },
    });
  });

  it("takes each value from the first source, in order, that gives it", async () => {
    const first = source("first", { previews: { itunes: ITUNES, deezerId: null }, links: { appleMusic: APPLE } });
    const second = source("second", {
      previews: { itunes: ITUNES_2, deezerId: "999" },
      links: { appleMusic: APPLE_2, deezer: DEEZER_2 },
    });
    const service = new MusicService({ catalogue: catalogue(), sources: [first, second] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toMatchObject({
      links: { appleMusic: APPLE, deezer: DEEZER_2 },
      previews: { itunes: ITUNES, deezerId: "999" },
    });
  });

  it("keeps Deezer's preview and link when iTunes throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const itunes = failingSource("itunes", "throws");
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes, source("deezer", deezerFinds())] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toMatchObject({
      links: { appleMusic: null, deezer: DEEZER },
      previews: { itunes: null, deezerId: "3135556" },
    });
  });

  it("keeps iTunes' preview and link when Deezer rejects", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const deezer = failingSource("deezer", "rejects");
    const service = new MusicService({ catalogue: catalogue(), sources: [source("itunes", itunesFinds()), deezer] });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toMatchObject({
      links: { appleMusic: APPLE, deezer: null },
      previews: { itunes: ITUNES, deezerId: null },
    });
  });

  it("still gives the song when every source fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const service = new MusicService({
      catalogue: catalogue(),
      sources: [failingSource("itunes", "throws"), failingSource("deezer", "rejects")],
    });
    expect((await service.getSong(song.id, AS_PERSON))?.toJSON()).toMatchObject({
      spotifyId: song.id,
      previews: { itunes: null, deezerId: null },
    });
  });

  it("asks every source once, with the catalogue's song", async () => {
    const itunes = source("itunes", itunesFinds());
    const deezer = source("deezer", deezerFinds());
    await new MusicService({ catalogue: catalogue(), sources: [itunes, deezer] }).getSong(song.id, AS_PERSON);
    expect(itunes.find).toHaveBeenCalledOnce();
    expect(itunes.find).toHaveBeenCalledWith(song);
    expect(deezer.find).toHaveBeenCalledOnce();
    expect(deezer.find).toHaveBeenCalledWith(song);
  });
});

describe("getSong with the pick's previous details", () => {
  const previousWith = (previews: { itunes: string | null; deezerId: string | null }, id = song.id) =>
    SongDetails.create({
      spotifyId: id,
      title: song.title,
      artists: song.artists,
      album: song.album,
      durationMs: song.durationMs,
      isrc: song.isrc,
      cover: song.cover,
      links: { spotify: `https://open.spotify.com/track/${id}`, appleMusic: APPLE_2, deezer: DEEZER_2 },
      previews,
      explicit: null, // saved before Radia knew
    });

  it("takes whether it's explicit from the catalogue, even when it keeps the previous previews", async () => {
    const service = new MusicService({ catalogue: catalogue({ getSong: async () => ({ ...song, explicit: true }) }), sources: [] });
    const details = await service.getSong(song.id, { userToken: TOKEN, previous: previousWith({ itunes: ITUNES_2, deezerId: null }) });
    expect(details?.previews.itunes).toBe(ITUNES_2);
    expect(details?.explicit).toBe(true);
  });

  it("keeps the previews and links already found for the same song, without asking the sources", async () => {
    const itunes = source("itunes", itunesFinds());
    const deezer = source("deezer", deezerFinds());
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes, deezer] });
    const result = await service.getSong(song.id, { userToken: TOKEN, previous: previousWith({ itunes: ITUNES_2, deezerId: "999" }) });
    expect(result?.toJSON()).toMatchObject({
      spotifyId: song.id,
      links: { appleMusic: APPLE_2, deezer: DEEZER_2 },
      previews: { itunes: ITUNES_2, deezerId: "999" },
    });
    expect(itunes.find).not.toHaveBeenCalled();
    expect(deezer.find).not.toHaveBeenCalled();
  });

  it("counts a Deezer preview alone as already found", async () => {
    const itunes = source("itunes", itunesFinds());
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes] });
    const result = await service.getSong(song.id, { userToken: TOKEN, previous: previousWith({ itunes: null, deezerId: "999" }) });
    expect(result?.previews).toEqual({ itunes: null, deezerId: "999" });
    expect(itunes.find).not.toHaveBeenCalled();
  });

  it("asks the sources again when the same song had no preview at all", async () => {
    const itunes = source("itunes", itunesFinds());
    const deezer = source("deezer", deezerFinds());
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes, deezer] });
    const result = await service.getSong(song.id, { userToken: TOKEN, previous: previousWith({ itunes: null, deezerId: null }) });
    expect(itunes.find).toHaveBeenCalledOnce();
    expect(deezer.find).toHaveBeenCalledOnce();
    expect(result?.previews).toEqual({ itunes: ITUNES, deezerId: "3135556" });
  });

  it("asks the sources as usual when the previous details are for a different song", async () => {
    const itunes = source("itunes", itunesFinds());
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes] });
    const result = await service.getSong(song.id, { userToken: TOKEN, previous: previousWith({ itunes: ITUNES_2, deezerId: "999" }, "OtherSong123") });
    expect(itunes.find).toHaveBeenCalledOnce();
    expect(result?.previews).toEqual({ itunes: ITUNES, deezerId: null });
  });

  it("asks the sources as usual when there are no previous details", async () => {
    const itunes = source("itunes", itunesFinds());
    const service = new MusicService({ catalogue: catalogue(), sources: [itunes] });
    const result = await service.getSong(song.id, { userToken: TOKEN, previous: null });
    expect(itunes.find).toHaveBeenCalledOnce();
    expect(result?.previews).toEqual({ itunes: ITUNES, deezerId: null });
  });
});

describe("the default music service", () => {
  it("searches Spotify's catalogue", async () => {
    defaults.catalogue.search.mockResolvedValue([song]);
    const found = await music.search("killers", AS_PERSON);
    expect(defaults.catalogue.search).toHaveBeenCalledWith("killers", TOKEN);
    expect(found.map((summary) => summary.id)).toEqual([song.id]);
  });

  it("gets songs from Spotify, then asks iTunes and Deezer, with iTunes first", async () => {
    defaults.catalogue.getSong.mockResolvedValue(song);
    defaults.itunesFind.mockResolvedValue({ previews: { itunes: ITUNES }, links: { appleMusic: APPLE } });
    // Pretend Deezer also offers an iTunes preview, to show iTunes' own wins.
    defaults.deezerFind.mockResolvedValue({ previews: { itunes: ITUNES_2, deezerId: "3135556" }, links: { deezer: DEEZER } });
    const result = await music.getSong(song.id, AS_PERSON);
    expect(defaults.catalogue.getSong).toHaveBeenCalledWith(song.id, TOKEN);
    expect(defaults.itunesFind).toHaveBeenCalledWith(song);
    expect(defaults.deezerFind).toHaveBeenCalledWith(song);
    expect(result?.toJSON()).toMatchObject({
      links: { appleMusic: APPLE, deezer: DEEZER },
      previews: { itunes: ITUNES, deezerId: "3135556" },
    });
  });
});

describe("findPreviews (a search result's preview, before it's picked)", () => {
  it("gives both previews when both sources find the song", async () => {
    const service = new MusicService({ catalogue: catalogue(), sources: [source("itunes", itunesFinds()), source("deezer", deezerFinds())] });
    expect(await service.findPreviews(song.id, AS_PERSON)).toEqual({ itunes: ITUNES, deezerId: "3135556" });
  });

  it("keeps the other's preview when one source fails, and gives nulls when none has one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const oneDown = new MusicService({ catalogue: catalogue(), sources: [failingSource("itunes", "rejects"), source("deezer", deezerFinds())] });
    expect(await oneDown.findPreviews(song.id, AS_PERSON)).toEqual({ itunes: null, deezerId: "3135556" });
    const none = new MusicService({ catalogue: catalogue(), sources: [source("itunes", null), source("deezer", {})] });
    expect(await none.findPreviews(song.id, AS_PERSON)).toEqual({ itunes: null, deezerId: null });
  });

  it("drops a preview address on an unexpected host", async () => {
    const odd = source("itunes", { previews: { itunes: "https://example.com/evil.m4a" } });
    const service = new MusicService({ catalogue: catalogue(), sources: [odd] });
    expect(await service.findPreviews(song.id, AS_PERSON)).toEqual({ itunes: null, deezerId: null });
  });

  it("gives null for a song the catalogue doesn't have, without asking the sources", async () => {
    const itunes = source("itunes", itunesFinds());
    const service = new MusicService({ catalogue: catalogue({ getSong: async () => null }), sources: [itunes] });
    expect(await service.findPreviews("Missing123", AS_PERSON)).toBeNull();
    expect(itunes.find).not.toHaveBeenCalled();
  });

  it("throws a MusicError when the catalogue fails", async () => {
    const service = new MusicService({ catalogue: catalogue({ getSong: async () => Promise.reject(new Error("503")) }), sources: [] });
    expect(await rejection(service.findPreviews(song.id, AS_PERSON))).toBeInstanceOf(MusicError);
  });
});

describe("without a person's token", () => {
  // Called the way a caller with no token would, despite the types.
  const NO_TOKEN = {} as { userToken: string };

  it("refuses to search with a MusicError, asking neither the catalogue nor the sources", async () => {
    const pretend = catalogue();
    const itunes = source("itunes", itunesFinds());
    const service = new MusicService({ catalogue: pretend, sources: [itunes] });
    expect(await rejection(service.search("killers", NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(pretend.search).not.toHaveBeenCalled();
    expect(pretend.getSong).not.toHaveBeenCalled();
    expect(itunes.find).not.toHaveBeenCalled();
  });

  it("refuses to look a song up with a MusicError, asking neither the catalogue nor the sources, even with previous details", async () => {
    const pretend = catalogue();
    const itunes = source("itunes", itunesFinds());
    const deezer = source("deezer", deezerFinds());
    const service = new MusicService({ catalogue: pretend, sources: [itunes, deezer] });
    expect(await rejection(service.getSong(song.id, NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(await rejection(service.getSong(song.id, { previous: null } as { userToken: string; previous: null }))).toBeInstanceOf(MusicError);
    expect(pretend.getSong).not.toHaveBeenCalled();
    expect(itunes.find).not.toHaveBeenCalled();
    expect(deezer.find).not.toHaveBeenCalled();
  });

  it("refuses to find previews with a MusicError, asking neither the catalogue nor the sources", async () => {
    const pretend = catalogue();
    const itunes = source("itunes", itunesFinds());
    const deezer = source("deezer", deezerFinds());
    const service = new MusicService({ catalogue: pretend, sources: [itunes, deezer] });
    expect(await rejection(service.findPreviews(song.id, NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(pretend.getSong).not.toHaveBeenCalled();
    expect(itunes.find).not.toHaveBeenCalled();
    expect(deezer.find).not.toHaveBeenCalled();
  });

  it("refuses in the default service too, asking neither Spotify, iTunes nor Deezer", async () => {
    defaults.catalogue.search.mockResolvedValue([song]);
    defaults.catalogue.getSong.mockResolvedValue(song);
    defaults.itunesFind.mockResolvedValue(itunesFinds());
    defaults.deezerFind.mockResolvedValue(deezerFinds());
    expect(await rejection(music.search("killers", NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(await rejection(music.getSong(song.id, NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(await rejection(music.findPreviews(song.id, NO_TOKEN))).toBeInstanceOf(MusicError);
    expect(defaults.catalogue.search).not.toHaveBeenCalled();
    expect(defaults.catalogue.getSong).not.toHaveBeenCalled();
    expect(defaults.itunesFind).not.toHaveBeenCalled();
    expect(defaults.deezerFind).not.toHaveBeenCalled();
  });
});

describe("findPreviews with a person's token", () => {
  it("looks the song up in the catalogue with their token", async () => {
    const pretend = catalogue();
    const service = new MusicService({ catalogue: pretend, sources: [source("itunes", itunesFinds())] });
    expect(await service.findPreviews(song.id, AS_PERSON)).toEqual({ itunes: ITUNES, deezerId: null });
    expect(pretend.getSong.mock.calls).toEqual([[song.id, TOKEN]]);
  });
});
