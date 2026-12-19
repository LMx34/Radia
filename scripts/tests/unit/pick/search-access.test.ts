// What the picker's song search shows (songSearchAccess in
// src/features/pick/search-access.ts), shared by the weekly pick and the
// Midweek Mix: the search box when the person is connected to Spotify (or
// their status couldn't be read, so the server decides), a "Connect Spotify"
// view when the feature is on and they aren't connected, and "Song search
// isn't available right now." when the feature is switched off.
import { describe, expect, it } from "vitest";
import { songSearchAccess } from "@/features/pick/search-access";

describe("songSearchAccess", () => {
  it("shows the search box to someone connected to Spotify", () => {
    expect(songSearchAccess({ enabled: true, connected: true })).toBe("search");
  });

  it("shows the search box when the status couldn't be read, leaving it to the server", () => {
    expect(songSearchAccess(null)).toBe("search");
  });

  it("asks someone who hasn't connected Spotify to connect, while the feature is on", () => {
    expect(songSearchAccess({ enabled: true, connected: false })).toBe("connect");
  });

  it("says search isn't available while the feature is switched off, whatever the connection says", () => {
    expect(songSearchAccess({ enabled: false, connected: false })).toBe("unavailable");
    expect(songSearchAccess({ enabled: false, connected: true })).toBe("unavailable");
  });
});
