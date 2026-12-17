// Song suggestions from a person's own Spotify, the pure parts
// (src/features/spotify/listening.ts): the songs they played most in the 7
// days before now (topPlayed), the play count's words (playCountLabel),
// whether their connection may read their playlists (hasPlaylistAccess),
// where a chosen song came from (chosenFrom), and the new permission Radia
// asks for (SPOTIFY_SCOPES).
import { describe, expect, it } from "vitest";
import { SPOTIFY_SCOPES } from "@/features/spotify/config";
import { chosenFrom, hasPlaylistAccess, playCountLabel, topPlayed, type Play } from "@/features/spotify/listening";
import type { SongSummary } from "@/lib/music/service";

const NOW = new Date("2026-12-17T06:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const song = (id: string, changes: Partial<SongSummary> = {}): SongSummary => ({
  id,
  title: `Song ${id}`,
  artists: `Artist ${id}`,
  album: `Album ${id}`,
  coverSmallUrl: `https://i.scdn.co/image/${id}`,
  explicit: false,
  ...changes,
});

// A play of song `id`, `ago` milliseconds before NOW.
const play = (id: string, ago: number, changes: Partial<SongSummary> = {}): Play => ({
  playedAt: new Date(NOW.getTime() - ago).toISOString(),
  track: song(id, changes),
});

// The suggestions as "id×plays", for short comparisons.
const brief = (plays: Play[], limit?: number) =>
  (limit === undefined ? topPlayed(plays, NOW) : topPlayed(plays, NOW, limit)).map((found) => `${found.track.id}×${found.plays}`);

describe("topPlayed", () => {
  it("gives the songs played most, with how many times each was played", () => {
    const plays = [
      play("A", 1 * HOUR),
      play("B", 2 * HOUR),
      play("A", 3 * HOUR),
      play("C", 4 * HOUR),
      play("A", 5 * HOUR),
      play("B", 6 * HOUR),
    ];
    expect(topPlayed(plays, NOW)).toEqual([
      { track: song("A"), plays: 3 },
      { track: song("B"), plays: 2 },
      { track: song("C"), plays: 1 },
    ]);
  });

  it("gives at most 3 by default", () => {
    const plays = [
      play("A", 1 * HOUR), play("A", 2 * HOUR), play("A", 3 * HOUR), play("A", 4 * HOUR),
      play("B", 5 * HOUR), play("B", 6 * HOUR), play("B", 7 * HOUR),
      play("C", 8 * HOUR), play("C", 9 * HOUR),
      play("D", 10 * HOUR),
    ];
    expect(brief(plays)).toEqual(["A×4", "B×3", "C×2"]);
  });

  it("gives at most the limit it's given", () => {
    const plays = [
      play("A", 1 * HOUR), play("A", 2 * HOUR), play("A", 3 * HOUR),
      play("B", 4 * HOUR), play("B", 5 * HOUR),
      play("C", 6 * HOUR),
    ];
    expect(brief(plays, 2)).toEqual(["A×3", "B×2"]);
    expect(brief(plays, 5)).toEqual(["A×3", "B×2", "C×1"]);
  });

  it("gives only the songs there are when fewer than 3 were played, and nothing when none were", () => {
    expect(brief([play("A", HOUR), play("B", 2 * HOUR), play("A", 3 * HOUR)])).toEqual(["A×2", "B×1"]);
    expect(brief([play("A", HOUR)])).toEqual(["A×1"]);
    expect(topPlayed([], NOW)).toEqual([]);
    expect(topPlayed([play("A", 8 * DAY)], NOW)).toEqual([]);
  });

  it("counts every play of a song played many times in a row", () => {
    const plays = Array.from({ length: 9 }, (_, index) => play("Loop", (index + 1) * 4 * MINUTE));
    expect(topPlayed([...plays, play("Other", 2 * HOUR)], NOW)).toEqual([
      { track: song("Loop"), plays: 9 },
      { track: song("Other"), plays: 1 },
    ]);
  });

  it("counts only the 7 days before now: a play exactly 7 days old is out, one at now is in", () => {
    const plays = [
      play("Now", 0),
      play("JustIn", 7 * DAY - 1000),
      play("Edge", 7 * DAY),
      play("Old", 8 * DAY),
    ];
    expect(brief(plays).sort()).toEqual(["JustIn×1", "Now×1"]);
  });

  it("leaves out plays after now", () => {
    expect(brief([play("Later", -MINUTE), play("A", HOUR)])).toEqual(["A×1"]);
  });

  it("counts the plays of one song only inside the window", () => {
    const plays = [play("A", HOUR), play("A", 7 * DAY), play("A", 9 * DAY), play("B", 2 * HOUR), play("B", 3 * HOUR)];
    expect(brief(plays)).toEqual(["B×2", "A×1"]);
  });

  it("counts a play given twice (saved by Radia and read live from Spotify) once, whatever the time's format", () => {
    const at = NOW.getTime() - 2 * HOUR;
    const plays: Play[] = [
      { playedAt: new Date(at).toISOString(), track: song("A") }, // 2026-12-17T04:00:00.000Z
      { playedAt: "2026-12-17T04:00:00+00:00", track: song("A") }, // as Postgres gives it back
      { playedAt: "2026-12-17T04:00:00Z", track: song("A") },
      { playedAt: new Date(at - HOUR).toISOString(), track: song("B") },
      { playedAt: new Date(at - 2 * HOUR).toISOString(), track: song("B") },
    ];
    expect(brief(plays)).toEqual(["B×2", "A×1"]);
  });

  it("puts a tie on plays in order of the song played most recently", () => {
    const plays = [play("Earlier", 1 * HOUR), play("Later", 30 * MINUTE), play("Earlier", 5 * HOUR), play("Later", 6 * HOUR)];
    expect(brief(plays)).toEqual(["Later×2", "Earlier×2"]);
    const reversed = [play("Earlier", 10 * MINUTE), play("Later", 30 * MINUTE), play("Earlier", 5 * HOUR), play("Later", 6 * HOUR)];
    expect(brief(reversed)).toEqual(["Earlier×2", "Later×2"]);
  });

  it("orders by plays, whatever order the plays are given in", () => {
    const plays = [play("C", HOUR), play("A", 2 * HOUR), play("B", 3 * HOUR), play("A", 4 * HOUR), play("B", 5 * HOUR), play("A", 6 * HOUR)];
    expect(brief(plays)).toEqual(["A×3", "B×2", "C×1"]);
    expect(brief([...plays].reverse())).toEqual(["A×3", "B×2", "C×1"]);
  });

  it("takes a song's title, artists, album, cover and explicit mark from its most recent play", () => {
    const plays = [
      play("A", 5 * HOUR, { title: "Old title", artists: "Old artist", album: "Old album", coverSmallUrl: null, explicit: false }),
      play("A", 1 * HOUR, { title: "New title", artists: "New artist", album: "New album", coverSmallUrl: "https://i.scdn.co/image/new", explicit: true }),
      play("A", 3 * HOUR, { title: "Middle title" }),
    ];
    expect(topPlayed(plays, NOW)).toEqual([
      {
        track: { id: "A", title: "New title", artists: "New artist", album: "New album", coverSmallUrl: "https://i.scdn.co/image/new", explicit: true },
        plays: 3,
      },
    ]);
  });
});

describe("playCountLabel", () => {
  it("says 1 play for one", () => {
    expect(playCountLabel(1)).toBe("1 play");
  });

  it("says N plays for more", () => {
    expect(playCountLabel(2)).toBe("2 plays");
    expect(playCountLabel(17)).toBe("17 plays");
    expect(playCountLabel(50)).toBe("50 plays");
  });
});

describe("hasPlaylistAccess", () => {
  it("is true when the connection's permissions include playlist-read-private", () => {
    expect(hasPlaylistAccess(["user-read-recently-played", "playlist-read-private"])).toBe(true);
    expect(hasPlaylistAccess(["playlist-read-private"])).toBe(true);
  });

  it("is false for a connection made before Radia asked for it, or with no permissions", () => {
    expect(
      hasPlaylistAccess([
        "user-read-recently-played",
        "user-top-read",
        "user-read-currently-playing",
        "user-library-read",
        "playlist-modify-private",
        "playlist-modify-public",
      ]),
    ).toBe(false);
    expect(hasPlaylistAccess([])).toBe(false);
  });

  it("is false for permissions that only look like it", () => {
    expect(hasPlaylistAccess(["playlist-read-collaborative", "playlist-modify-private"])).toBe(false);
  });
});

describe("chosenFrom", () => {
  it("keeps search, suggestion and playlist", () => {
    expect(chosenFrom("search")).toBe("search");
    expect(chosenFrom("suggestion")).toBe("suggestion");
    expect(chosenFrom("playlist")).toBe("playlist");
  });

  it("counts anything else, or nothing, as search", () => {
    for (const value of ["", "albums", "Suggestion", "PLAYLIST", " playlist", "suggestions", "top", null, undefined, 3, true, {}, ["playlist"]]) {
      expect(chosenFrom(value), JSON.stringify(value) ?? "undefined").toBe("search");
    }
  });
});

describe("SPOTIFY_SCOPES", () => {
  it("asks for playlist-read-private, to list the person's playlists and their songs", () => {
    expect(SPOTIFY_SCOPES).toContain("playlist-read-private");
  });
});
