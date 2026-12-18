// "Create in Spotify", the playlist builder's parts with no I/O
// (src/features/spotify/save-week.ts):
// - checkPlaylistName: the name trimmed, refused when empty or over 100
//   characters (counted as characters, not UTF-16 units);
// - checkCover: a cover is valid base64, at most 256 KB as base64, and a JPEG
//   (its bytes start FF D8 FF);
// - hasCoverUpload: whether a connection may upload a cover
//   (ugc-image-upload);
// - weekSongList: the week's songs for the sheet, in the Feed's order, each
//   Spotify song once at its first place, liked when the person liked any
//   pick of it;
// - chosenTrackUris: the ticked songs as spotify:track:<id>, only those in the
//   list, in the list's order, each once.
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  COVER_MAX_BASE64,
  PLAYLIST_NAME_MAX,
  checkCover,
  checkPlaylistName,
  chosenTrackUris,
  hasCoverUpload,
  weekSongList,
  type WeekSong,
} from "@/features/spotify/save-week";

// A valid Spotify track ID: 22 letters and digits.
const tid = (n: number) => `Trk${String(n).padStart(19, "0")}`;
const uri = (n: number) => `spotify:track:${tid(n)}`;

const KB256 = 256 * 1024;

// A JPEG's bytes (FF D8 FF, then whatever follows) of the given length, as base64.
function jpegBase64(bytes: number): string {
  const buffer = Buffer.alloc(bytes, 0x41);
  buffer[0] = 0xff;
  buffer[1] = 0xd8;
  buffer[2] = 0xff;
  buffer[3] = 0xe0;
  return buffer.toString("base64");
}

describe("the limits", () => {
  it("allows names of up to 100 characters", () => {
    expect(PLAYLIST_NAME_MAX).toBe(100);
  });

  it("allows covers of up to 256 KB as base64", () => {
    expect(COVER_MAX_BASE64).toBe(KB256);
  });
});

describe("checkPlaylistName", () => {
  it("accepts a name and gives it back trimmed", () => {
    expect(checkPlaylistName("  Road trip  ")).toEqual({ ok: true, name: "Road trip" });
    expect(checkPlaylistName("Radia · 20 Dec 2026")).toEqual({ ok: true, name: "Radia · 20 Dec 2026" });
  });

  it("refuses an empty name, or one that's only spaces, as empty", () => {
    expect(checkPlaylistName("")).toEqual({ ok: false, error: "empty" });
    expect(checkPlaylistName("   \t\n ")).toEqual({ ok: false, error: "empty" });
  });

  it("accepts exactly 100 characters and refuses 101 as too long", () => {
    expect(checkPlaylistName("a".repeat(100))).toEqual({ ok: true, name: "a".repeat(100) });
    expect(checkPlaylistName("a".repeat(101))).toEqual({ ok: false, error: "too-long" });
  });

  it("counts the length after trimming", () => {
    expect(checkPlaylistName(`   ${"b".repeat(100)}   `)).toEqual({ ok: true, name: "b".repeat(100) });
  });

  it("counts characters, not UTF-16 units, so 100 emoji fit and 101 don't", () => {
    const note = "🎵"; // two UTF-16 units, one character
    expect(checkPlaylistName(note.repeat(100))).toEqual({ ok: true, name: note.repeat(100) });
    expect(checkPlaylistName(note.repeat(101))).toEqual({ ok: false, error: "too-long" });
  });
});

describe("checkCover", () => {
  it("accepts a JPEG as base64", () => {
    expect(checkCover(jpegBase64(2000))).toBe(true);
  });

  it("accepts a cover of exactly 256 KB as base64, and refuses one just over", () => {
    const exactly = jpegBase64((KB256 / 4) * 3);
    expect(exactly.length).toBe(KB256);
    expect(checkCover(exactly)).toBe(true);
    const over = jpegBase64((KB256 / 4) * 3 + 3);
    expect(over.length).toBeGreaterThan(KB256);
    expect(checkCover(over)).toBe(false);
  });

  it("refuses an image that isn't a JPEG (a PNG, a WebP)", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
    const webp = Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1").toString("base64");
    expect(checkCover(png)).toBe(false);
    expect(checkCover(webp)).toBe(false);
  });

  it("refuses bytes that only start like a JPEG (FF D8 without the third FF)", () => {
    expect(checkCover(Buffer.from([0xff, 0xd8, 0x00, 0x00, 0x00, 0x00]).toString("base64"))).toBe(false);
  });

  it("refuses text that isn't base64, a data URL, and an empty string", () => {
    expect(checkCover("this is not base64!!")).toBe(false);
    expect(checkCover(`data:image/jpeg;base64,${jpegBase64(300)}`)).toBe(false);
    expect(checkCover("")).toBe(false);
  });
});

describe("hasCoverUpload", () => {
  it("is true only when the connection has ugc-image-upload", () => {
    expect(hasCoverUpload(["playlist-modify-private", "ugc-image-upload"])).toBe(true);
    expect(hasCoverUpload(["ugc-image-upload"])).toBe(true);
    expect(hasCoverUpload(["playlist-modify-private", "playlist-modify-public", "playlist-read-private"])).toBe(false);
    expect(hasCoverUpload([])).toBe(false);
  });
});

type PickRow = Parameters<typeof weekSongList>[0][number];

const pick = (id: string, n: number, changes: Partial<PickRow> = {}): PickRow => ({
  id,
  spotify_track_id: tid(n),
  track_name: `Song ${n}`,
  artist_name: `Artist ${n}`,
  album_art_url: `https://i.scdn.co/image/art${n}`,
  ...changes,
});

const song = (n: number, liked = false, changes: Partial<WeekSong> = {}): WeekSong => ({
  trackId: tid(n),
  title: `Song ${n}`,
  artist: `Artist ${n}`,
  artworkUrl: `https://i.scdn.co/image/art${n}`,
  liked,
  ...changes,
});

describe("weekSongList", () => {
  it("gives each pick's song with its title, artist and artwork, in the picks' order, unliked with no likes", () => {
    expect(weekSongList([pick("p3", 3), pick("p1", 1), pick("p2", 2)], new Set())).toEqual([song(3), song(1), song(2)]);
  });

  it("keeps a missing artwork as null", () => {
    expect(weekSongList([pick("p1", 1, { album_art_url: null })], new Set())).toEqual([song(1, false, { artworkUrl: null })]);
  });

  it("gives a song picked by several people once, at its first place", () => {
    const list = weekSongList([pick("a", 1), pick("b", 2), pick("c", 1), pick("d", 3), pick("e", 2)], new Set());
    expect(list.map((entry) => entry.trackId)).toEqual([tid(1), tid(2), tid(3)]);
  });

  it("marks a song liked when the person liked any of its picks, the later one included", () => {
    const list = weekSongList([pick("a", 1), pick("b", 2), pick("c", 1), pick("d", 3)], new Set(["c"]));
    expect(list).toEqual([song(1, true), song(2), song(3)]);
  });

  it("marks only the liked songs, and ignores liked picks that aren't in the week", () => {
    const list = weekSongList([pick("a", 1), pick("b", 2), pick("c", 3)], new Set(["b", "someone-elses-old-pick"]));
    expect(list.map((entry) => [entry.trackId, entry.liked])).toEqual([
      [tid(1), false],
      [tid(2), true],
      [tid(3), false],
    ]);
  });

  it("leaves out picks whose ID isn't 22 letters and digits, keeping the rest", () => {
    const valid = "4uLU6hMCjMI75M1A2tKUQC";
    const list = weekSongList(
      [
        pick("short", 0, { spotify_track_id: valid.slice(0, 21) }),
        pick("long", 0, { spotify_track_id: `${valid}A` }),
        pick("dash", 0, { spotify_track_id: "4uLU6hMCjMI75M1A2tKU-C" }),
        pick("empty", 0, { spotify_track_id: "" }),
        pick("good", 5, { spotify_track_id: valid }),
      ],
      new Set(["good"]),
    );
    expect(list).toEqual([song(5, true, { trackId: valid })]);
  });

  it("gives an empty list when no ID is valid, and a list again once one is", () => {
    expect(weekSongList([pick("x", 0, { spotify_track_id: "local-file" })], new Set(["x"]))).toEqual([]);
    expect(weekSongList([pick("x", 0, { spotify_track_id: "local-file" }), pick("y", 4)], new Set())).toEqual([song(4)]);
  });
});

describe("chosenTrackUris", () => {
  const songs = [song(2), song(1), song(3), song(4)];

  it("gives the chosen songs as spotify:track:<id>, in the list's order, not the order chosen", () => {
    expect(chosenTrackUris(songs, [tid(4), tid(2), tid(3)])).toEqual([uri(2), uri(3), uri(4)]);
  });

  it("gives every song when all are chosen", () => {
    expect(chosenTrackUris(songs, [tid(1), tid(2), tid(3), tid(4)])).toEqual([uri(2), uri(1), uri(3), uri(4)]);
  });

  it("ignores IDs that aren't in the list", () => {
    expect(chosenTrackUris(songs, [tid(9), tid(1), "not-a-spotify-id", tid(8)])).toEqual([uri(1)]);
  });

  it("gives a song chosen twice once", () => {
    expect(chosenTrackUris(songs, [tid(3), tid(3), tid(2), tid(3)])).toEqual([uri(2), uri(3)]);
  });

  it("gives nothing when nothing in the list is chosen", () => {
    expect(chosenTrackUris(songs, [tid(1)])).toEqual([uri(1)]);
    expect(chosenTrackUris(songs, [])).toEqual([]);
    expect(chosenTrackUris(songs, [tid(9)])).toEqual([]);
  });
});
