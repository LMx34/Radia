// "Open in Spotify" asks someone to connect Spotify first, but only with the
// feature switched on and the person not connected
// (src/features/spotify/connect-sheet.tsx, used by
// src/features/posts/spotify-pill.tsx). Switched off, logged out, or when the
// status can't be read, the link works as before.
import { describe, expect, it, vi } from "vitest";

const getMySpotifyStatus = vi.hoisted(() => vi.fn());
vi.mock("@/features/spotify/actions", () => ({ getMySpotifyStatus }));

const { mustConnectToOpen, mySpotifyStatusOnce } = await import("@/features/spotify/connect-sheet");

const status = (enabled: boolean, connected: boolean) => ({ enabled, connected, spotifyName: null, dismissed: false });

describe("mustConnectToOpen", () => {
  it("asks only with the feature on and no connection", () => {
    expect(mustConnectToOpen(status(true, false))).toBe(true);
  });

  it("lets the link work when connected", () => {
    expect(mustConnectToOpen(status(true, true))).toBe(false);
  });

  it("lets the link work with the feature off (the live site) or logged out", () => {
    expect(mustConnectToOpen(status(false, false))).toBe(false);
  });

  it("lets the link work when the status couldn't be read", () => {
    expect(mustConnectToOpen(null)).toBe(false);
  });

  it("asks dismissed people too: tapping Open is their own choice", () => {
    expect(mustConnectToOpen({ ...status(true, false), dismissed: true })).toBe(true);
  });
});

describe("mySpotifyStatusOnce", () => {
  it("asks the server once per page and turns a failure into null", async () => {
    getMySpotifyStatus.mockRejectedValueOnce(new Error("offline"));
    const [a, b] = await Promise.all([mySpotifyStatusOnce(), mySpotifyStatusOnce()]);
    expect(a).toBeNull();
    expect(b).toBeNull();
    expect(getMySpotifyStatus).toHaveBeenCalledTimes(1);
  });
});
