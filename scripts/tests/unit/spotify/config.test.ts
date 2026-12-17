// Connecting Spotify, its settings (src/features/spotify/config.ts): the
// permissions Radia asks for, and the switch, which is on only when
// SPOTIFY_OAUTH_ENABLED is "true" and all four other settings are there.
import { describe, expect, it, vi } from "vitest";
import { SPOTIFY_SCOPES, spotifyOAuthSettings } from "@/features/spotify/config";
import { ALL_SETTINGS, CLIENT_ID, CLIENT_SECRET, OFF_SETTINGS, REDIRECT_URI, TOKEN_KEY } from "./kit";

const expected = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUri: REDIRECT_URI, tokenKey: TOKEN_KEY };

describe("SPOTIFY_SCOPES", () => {
  it("asks for exactly the seven permissions (with playlist-read-private, for the person's playlists), each once", () => {
    expect([...SPOTIFY_SCOPES].sort()).toEqual(
      [
        "user-read-recently-played",
        "user-top-read",
        "user-read-currently-playing",
        "user-library-read",
        "playlist-modify-private",
        "playlist-modify-public",
        "playlist-read-private",
      ].sort(),
    );
  });
});

describe("spotifyOAuthSettings", () => {
  it("gives the client ID, secret, redirect address and token key when switched on with every setting", () => {
    expect(spotifyOAuthSettings({ ...ALL_SETTINGS })).toEqual(expected);
  });

  it("is off (null) when any setting is missing or empty, or the switch isn't \"true\"", () => {
    expect(spotifyOAuthSettings({ ...ALL_SETTINGS })).toEqual(expected);
    for (const [label, changes] of OFF_SETTINGS) {
      expect(spotifyOAuthSettings({ ...ALL_SETTINGS, ...changes }), label).toBeNull();
    }
  });

  it("is off with no settings at all", () => {
    expect(spotifyOAuthSettings({ ...ALL_SETTINGS })).toEqual(expected);
    expect(spotifyOAuthSettings({})).toBeNull();
  });

  it("reads process.env when given nothing", () => {
    for (const [name, value] of Object.entries(ALL_SETTINGS)) vi.stubEnv(name, value);
    expect(spotifyOAuthSettings()).toEqual(expected);
    vi.stubEnv("SPOTIFY_OAUTH_ENABLED", "false");
    expect(spotifyOAuthSettings()).toBeNull();
  });
});
