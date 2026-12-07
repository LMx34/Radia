// A song's stored details (src/lib/music/schema.ts): reading and checking the
// versioned JSON kept in picks.music (version 2 added whether the song is
// explicit), building it from Spotify's answer or from a pick's older columns,
// and the order to try its previews in.
import { describe, expect, it } from "vitest";
import {
  MusicDataError,
  previewSourcesForPick,
  SONG_DETAILS_VERSION,
  SongDetails,
  type SongDetailsData,
} from "@/lib/music/schema";

const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/brightside.m4a";

const valid = (): SongDetailsData => ({
  v: 2,
  spotifyId: "3n3Ppam7vgaVa1iaRUc9Lp",
  title: "Mr. Brightside",
  artists: ["The Killers"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: "https://i.scdn.co/image/large", small: "https://i.scdn.co/image/small" },
  links: {
    spotify: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
    appleMusic: "https://music.apple.com/au/album/mr-brightside/1?i=2",
    deezer: "https://www.deezer.com/track/3135556",
  },
  previews: { itunes: ITUNES, deezerId: "3135556" },
  explicit: false,
});

// Without the version, as SongDetails.create takes it.
const withoutVersion = (data: SongDetailsData = valid()): Omit<SongDetailsData, "v"> => {
  const { v: _version, ...rest } = data;
  void _version;
  return rest;
};

type Change = (data: SongDetailsData) => unknown;

// The valid object is accepted, and the same object with one change isn't.
function expectRefused(change: Change) {
  expect(SongDetails.parse(valid()), "the unchanged object is accepted").not.toBeNull();
  const changed = valid();
  const result = change(changed) ?? changed;
  expect(SongDetails.parse(result)).toBeNull();
}

// The valid object with one change is still accepted.
function expectAccepted(change: Change) {
  const changed = valid();
  const result = change(changed) ?? changed;
  expect(SongDetails.parse(result)?.toJSON()).toEqual(result);
}

describe("SongDetails.parse", () => {
  it("accepts a valid version-2 object, and its getters give back the same values", () => {
    const details = SongDetails.parse(valid());
    expect({
      spotifyId: details?.spotifyId,
      title: details?.title,
      artists: details?.artists,
      album: details?.album,
      durationMs: details?.durationMs,
      isrc: details?.isrc,
      cover: details?.cover,
      links: details?.links,
      previews: details?.previews,
      explicit: details?.explicit,
    }).toEqual(withoutVersion());
  });

  it("gives back, from toJSON, an object equal to what it read, which it accepts again", () => {
    const json = SongDetails.parse(valid())?.toJSON();
    expect(json).toEqual(valid());
    expect(SongDetails.parse(json)?.toJSON()).toEqual(valid());
    expect(SongDetails.parse(JSON.parse(JSON.stringify(json ?? null)))?.toJSON()).toEqual(valid());
  });

  it("accepts a song with no length, ISRC, cover, Apple Music or Deezer link, or previews", () => {
    expectAccepted((data) => {
      data.durationMs = null;
      data.isrc = null;
      data.cover = null;
      data.links.appleMusic = null;
      data.links.deezer = null;
      data.previews = { itunes: null, deezerId: null };
    });
  });

  it("gives null, without throwing, for null and anything that isn't an object", () => {
    expect(SongDetails.parse(valid())).not.toBeNull();
    for (const value of [null, undefined, "a song", 42, true, [], [valid()]]) {
      expect(SongDetails.parse(value), JSON.stringify(value) ?? "undefined").toBeNull();
    }
  });

  it("gives null for a missing version", () => {
    expectRefused((data) => {
      const { v: _version, ...rest } = data;
      void _version;
      return rest;
    });
  });

  it("gives null for a version it doesn't know (such as a future one)", () => {
    for (const v of [0, 3, "2", null]) {
      expectRefused((data) => ({ ...data, v }));
    }
  });

  it("gives null when a required field is missing", () => {
    for (const field of ["spotifyId", "title", "artists", "album", "links", "previews"] as const) {
      expectRefused((data) => {
        const copy: Record<string, unknown> = { ...data };
        delete copy[field];
        return copy;
      });
    }
    expectRefused((data) => ({ ...data, links: { appleMusic: null, deezer: null } }));
  });

  it("gives null for an empty list of artists", () => {
    expectRefused((data) => {
      data.artists = [];
    });
  });

  it("gives null, without throwing, for fields of the wrong kind", () => {
    expectRefused((data) => ({ ...data, artists: "The Killers" }));
    expectRefused((data) => ({ ...data, links: null }));
    expectRefused((data) => ({ ...data, previews: 5 }));
    expectRefused((data) => ({ ...data, cover: "https://i.scdn.co/image/large" }));
  });

  it("accepts only a cover on https://i.scdn.co", () => {
    for (const bad of [
      "http://i.scdn.co/image/large",
      "https://example.com/cover.jpg",
      "https://i.scdn.co.evil.com/image/large",
      "not a url",
    ]) {
      expectRefused((data) => {
        data.cover = { large: bad, small: "https://i.scdn.co/image/small" };
      });
      expectRefused((data) => {
        data.cover = { large: "https://i.scdn.co/image/large", small: bad };
      });
    }
  });

  it("accepts only a Spotify link on https://open.spotify.com", () => {
    for (const bad of [
      "http://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
      "https://example.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
      "https://open.spotify.com.evil.com/track/x",
      "javascript:alert(1)",
    ]) {
      expectRefused((data) => {
        data.links.spotify = bad;
      });
    }
  });

  it("accepts an Apple Music link on music.apple.com or itunes.apple.com, over https only", () => {
    expectAccepted((data) => {
      data.links.appleMusic = "https://itunes.apple.com/au/album/mr-brightside/1?i=2";
    });
    for (const bad of [
      "http://music.apple.com/au/album/x?i=2",
      "https://apple.com/au/album/x",
      "https://music.apple.com.evil.com/x",
    ]) {
      expectRefused((data) => {
        data.links.appleMusic = bad;
      });
    }
  });

  it("accepts a Deezer link on www.deezer.com or deezer.com, over https only", () => {
    expectAccepted((data) => {
      data.links.deezer = "https://deezer.com/track/3135556";
    });
    for (const bad of ["http://www.deezer.com/track/3135556", "https://evil.com/track/3135556", "https://deezer.com.evil.com/x"]) {
      expectRefused((data) => {
        data.links.deezer = bad;
      });
    }
  });

  it("accepts an iTunes preview only from https://audio-ssl.itunes.apple.com, up to 1000 characters", () => {
    const prefix = "https://audio-ssl.itunes.apple.com/";
    expectAccepted((data) => {
      data.previews.itunes = prefix + "a".repeat(1000 - prefix.length);
    });
    expectRefused((data) => {
      data.previews.itunes = prefix + "a".repeat(1001 - prefix.length);
    });
    for (const bad of [
      "http://audio-ssl.itunes.apple.com/x.m4a",
      "https://example.com/x.m4a",
      "https://audio-ssl.itunes.apple.com.evil.com/x.m4a",
    ]) {
      expectRefused((data) => {
        data.previews.itunes = bad;
      });
    }
  });

  it("accepts a Deezer ID of 1 to 20 digits, or null, and nothing else", () => {
    for (const good of ["1", "1".repeat(20), null]) {
      expectAccepted((data) => {
        data.previews.deezerId = good;
      });
    }
    for (const bad of ["", "1".repeat(21), "12a", "-1", "1 2", "../1"]) {
      expectRefused((data) => {
        data.previews.deezerId = bad;
      });
    }
  });
});

describe("SongDetails.create", () => {
  it("sets the version to the latest, which is 2", () => {
    expect(SONG_DETAILS_VERSION).toBe(2);
    expect(SongDetails.create(withoutVersion()).toJSON()).toEqual(valid());
  });

  it("throws a MusicDataError for invalid data", () => {
    expect(() => SongDetails.create({ ...withoutVersion(), artists: [] })).toThrow(MusicDataError);
    expect(() =>
      SongDetails.create({ ...withoutVersion(), cover: { large: "https://example.com/a.jpg", small: "https://example.com/a.jpg" } }),
    ).toThrow(MusicDataError);
    expect(() =>
      SongDetails.create({ ...withoutVersion(), previews: { itunes: null, deezerId: "abc" } }),
    ).toThrow(MusicDataError);
  });
});

describe("whether the song is explicit (version 2)", () => {
  // The valid object as version 1 stored it, before `explicit` existed.
  const versionOne = () => {
    const { explicit: _explicit, ...rest } = valid();
    void _explicit;
    return { ...rest, v: 1 };
  };

  it("accepts true, false, or null when it isn't known", () => {
    for (const explicit of [true, false, null]) expectAccepted((data) => ({ ...data, explicit }));
    expect(SongDetails.parse({ ...valid(), explicit: true })?.explicit).toBe(true);
    expect(SongDetails.parse({ ...valid(), explicit: false })?.explicit).toBe(false);
  });

  it("refuses anything else, and a version-2 object without it", () => {
    for (const explicit of ["yes", "true", 1, 0, {}]) expectRefused((data) => ({ ...data, explicit }));
    expectRefused((data) => {
      const { explicit: _explicit, ...rest } = data;
      void _explicit;
      return rest;
    });
  });

  it("still reads version 1 (picks saved before it), as not known, and gives it back as version 2", () => {
    const details = SongDetails.parse(versionOne());
    expect(details?.explicit).toBeNull();
    expect(details?.toJSON()).toEqual({ ...valid(), explicit: null });
    expect(SongDetails.parse(details?.toJSON())?.toJSON()).toEqual({ ...valid(), explicit: null });
  });

  it("checks version 1's fields as before", () => {
    expect(SongDetails.parse({ ...versionOne(), artists: [] })).toBeNull();
    expect(SongDetails.parse({ ...versionOne(), links: { ...valid().links, spotify: "https://example.com/x" } })).toBeNull();
  });

  it("is kept when a song is created", () => {
    expect(SongDetails.create({ ...withoutVersion(), explicit: true }).explicit).toBe(true);
    expect(SongDetails.create({ ...withoutVersion(), explicit: null }).toJSON().explicit).toBeNull();
  });
});

describe("SongDetails.fromLegacyColumns", () => {
  const row = {
    spotify_track_id: "1xznGGDReH1oQq0xzbwXa3",
    track_name: "One Kiss (with Dua Lipa)",
    artist_name: "Calvin Harris, Dua Lipa",
    album_name: "One Kiss",
    album_art_url: "https://i.scdn.co/image/one-kiss",
    spotify_url: "https://open.spotify.com/track/1xznGGDReH1oQq0xzbwXa3",
    preview_url: ITUNES,
  };

  it("builds the song from a pick's older columns", () => {
    expect(SongDetails.fromLegacyColumns(row)?.toJSON()).toEqual({
      v: 2,
      spotifyId: "1xznGGDReH1oQq0xzbwXa3",
      title: "One Kiss (with Dua Lipa)",
      artists: ["Calvin Harris", "Dua Lipa"],
      album: "One Kiss",
      durationMs: null,
      isrc: null,
      cover: { large: "https://i.scdn.co/image/one-kiss", small: "https://i.scdn.co/image/one-kiss" },
      links: { spotify: "https://open.spotify.com/track/1xznGGDReH1oQq0xzbwXa3", appleMusic: null, deezer: null },
      previews: { itunes: ITUNES, deezerId: null },
      explicit: null,
    });
  });

  it("has no iTunes preview when the pick had none", () => {
    expect(SongDetails.fromLegacyColumns({ ...row, preview_url: null })?.previews).toEqual({ itunes: null, deezerId: null });
  });

  it("gives null when the result wouldn't be valid", () => {
    expect(SongDetails.fromLegacyColumns(row)).not.toBeNull();
    expect(SongDetails.fromLegacyColumns({ ...row, spotify_url: "https://example.com/track/1" })).toBeNull();
    expect(SongDetails.fromLegacyColumns({ ...row, preview_url: "https://example.com/preview.m4a" })).toBeNull();
    expect(SongDetails.fromLegacyColumns({ ...row, album_art_url: "https://example.com/cover.jpg" })).toBeNull();
  });
});

describe("artistLine", () => {
  it("joins the artists with a comma and a space, as artist_name always has", () => {
    expect(SongDetails.create({ ...withoutVersion(), artists: ["Calvin Harris", "Dua Lipa"] }).artistLine).toBe(
      "Calvin Harris, Dua Lipa",
    );
    expect(SongDetails.create(withoutVersion()).artistLine).toBe("The Killers");
  });
});

describe("the previews to try", () => {
  const withPreviews = (previews: SongDetailsData["previews"]) => SongDetails.create({ ...withoutVersion(), previews });

  it("tries the iTunes preview first, then Deezer's through Radia's own address", () => {
    expect(withPreviews({ itunes: ITUNES, deezerId: "3135556" }).previewSources()).toEqual([
      ITUNES,
      "/api/previews/deezer/3135556",
    ]);
  });

  it("has only the iTunes preview when there's no Deezer one", () => {
    expect(withPreviews({ itunes: ITUNES, deezerId: null }).previewSources()).toEqual([ITUNES]);
  });

  it("has only the Deezer preview when there's no iTunes one", () => {
    expect(withPreviews({ itunes: null, deezerId: "3135556" }).previewSources()).toEqual(["/api/previews/deezer/3135556"]);
  });

  it("is empty when there's neither", () => {
    const details = withPreviews({ itunes: null, deezerId: null });
    expect(details.title).toBe("Mr. Brightside");
    expect(details.previewSources()).toEqual([]);
  });

  it("gives the iTunes preview's address on its own, or null", () => {
    expect(withPreviews({ itunes: ITUNES, deezerId: "3135556" }).itunesPreviewUrl()).toBe(ITUNES);
    expect(withPreviews({ itunes: null, deezerId: "3135556" }).itunesPreviewUrl()).toBeNull();
  });
});

describe("previewSourcesForPick", () => {
  const OLD = "https://audio-ssl.itunes.apple.com/itunes-assets/old.m4a";

  it("uses the stored song details when they can be read", () => {
    expect(previewSourcesForPick({ music: valid(), preview_url: OLD })).toEqual([ITUNES, "/api/previews/deezer/3135556"]);
  });

  it("trusts the stored song details over the older column, even with only a Deezer preview", () => {
    const music = { ...valid(), previews: { itunes: null, deezerId: "3135556" } };
    expect(previewSourcesForPick({ music, preview_url: OLD })).toEqual(["/api/previews/deezer/3135556"]);
  });

  it("falls back to preview_url when there are no stored details, and gives nothing when there's neither", () => {
    expect(previewSourcesForPick({ music: null, preview_url: OLD })).toEqual([OLD]);
    expect(previewSourcesForPick({ music: null, preview_url: null })).toEqual([]);
    expect(previewSourcesForPick({ music: { v: 99 }, preview_url: null })).toEqual([]);
  });

  it("falls back to preview_url when the stored details are corrupted or from a future version", () => {
    expect(previewSourcesForPick({ music: { ...valid(), artists: [] }, preview_url: OLD })).toEqual([OLD]);
    expect(previewSourcesForPick({ music: { ...valid(), v: 3 }, preview_url: OLD })).toEqual([OLD]);
    expect(previewSourcesForPick({ music: "garbage", preview_url: OLD })).toEqual([OLD]);
  });
});
