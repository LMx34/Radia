// Saving the latest revealed week to Spotify, the parts with no I/O
// (src/features/spotify/save-week.ts) that stay as they were: the default
// playlist name, the description, whether a connection may make playlists,
// and the playlist's address. The playlist builder's own helpers are in
// save-week-builder.test.ts.
import { describe, expect, it } from "vitest";
import {
  WEEK_PLAYLIST_DESCRIPTION,
  hasPlaylistSaving,
  playlistUrl,
  weekPlaylistName,
} from "@/features/spotify/save-week";

describe("weekPlaylistName", () => {
  it("names the Feed's playlist Radia · and the reveal's date in Brisbane (day, short month, year)", () => {
    // Sunday 20 December 2026, 1pm in Brisbane.
    expect(weekPlaylistName("2026-12-20T03:00:00.000Z", null)).toBe("Radia · 20 Dec 2026");
  });

  it("takes the date in Brisbane, not UTC", () => {
    // 14:00 UTC on the 19th is midnight on the 20th in Brisbane; a second
    // earlier is still the 19th there.
    expect(weekPlaylistName("2026-12-19T14:00:00.000Z", null)).toBe("Radia · 20 Dec 2026");
    expect(weekPlaylistName("2026-12-19T13:59:59.000Z", null)).toBe("Radia · 19 Dec 2026");
  });

  it("writes a single-digit day without a leading zero, and the year it falls in", () => {
    expect(weekPlaylistName("2027-01-03T03:00:00.000Z", null)).toBe("Radia · 3 Jan 2027");
  });

  it("puts the group's name first for a group's playlist", () => {
    expect(weekPlaylistName("2026-12-20T03:00:00.000Z", "Sunday Club")).toBe("Sunday Club · Radia · 20 Dec 2026");
  });

  it("cuts a group name over 60 characters to its first 60, and leaves one of exactly 60 whole", () => {
    const sixty = "G".repeat(60);
    expect(weekPlaylistName("2026-12-20T03:00:00.000Z", `${sixty}XYZ`)).toBe(`${sixty} · Radia · 20 Dec 2026`);
    expect(weekPlaylistName("2026-12-20T03:00:00.000Z", sixty)).toBe(`${sixty} · Radia · 20 Dec 2026`);
  });
});

describe("WEEK_PLAYLIST_DESCRIPTION", () => {
  it("is Songs of the week from Radia", () => {
    expect(WEEK_PLAYLIST_DESCRIPTION).toBe("Songs of the week from Radia");
  });
});

describe("hasPlaylistSaving", () => {
  it("is true only when the connection has playlist-modify-private", () => {
    expect(hasPlaylistSaving(["user-top-read", "playlist-modify-private"])).toBe(true);
    expect(hasPlaylistSaving(["playlist-modify-private"])).toBe(true);
    expect(hasPlaylistSaving(["user-top-read", "playlist-modify-public", "playlist-read-private"])).toBe(false);
    expect(hasPlaylistSaving([])).toBe(false);
  });
});

describe("playlistUrl", () => {
  it("gives the playlist's address on open.spotify.com", () => {
    expect(playlistUrl("37i9dQZF1DXcBWIGoYBM5M")).toBe("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
  });
});
