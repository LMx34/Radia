// The permissions Radia asks Spotify for (SPOTIFY_SCOPES in
// src/features/spotify/config.ts). Since "Create in Spotify" (December 2026)
// they include ugc-image-upload, to upload a playlist's cover; connect's
// redirect asks for exactly this list (connect-route.test.ts).
import { describe, expect, it } from "vitest";
import { SPOTIFY_SCOPES } from "@/features/spotify/config";

describe("SPOTIFY_SCOPES", () => {
  it("asks for ugc-image-upload, so new connections can add a playlist cover", () => {
    expect(SPOTIFY_SCOPES).toContain("ugc-image-upload");
  });

  it("asks for exactly the eight permissions (the seven before, and ugc-image-upload), each once", () => {
    expect([...SPOTIFY_SCOPES].sort()).toEqual(
      [
        "user-read-recently-played",
        "user-top-read",
        "user-read-currently-playing",
        "user-library-read",
        "playlist-modify-private",
        "playlist-modify-public",
        "playlist-read-private",
        "ugc-image-upload",
      ].sort(),
    );
  });
});
