// Connecting Spotify, the server actions (src/features/spotify/actions.ts):
// the signed-in person's own status (through my_spotify_status()), "Don't ask
// again" (through dismiss_my_spotify_prompt()) and Settings' "Disconnect",
// which deletes their connection and its tokens. None of them ever throws.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectSpotify, dismissSpotifyPrompt, getMySpotifyStatus } from "@/features/spotify/actions";
import { sealToken } from "@/features/spotify/crypto";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";
import { OFF_SETTINGS, TOKEN_KEY, claimsFor, connectionsTable, rpcRows, switchOn, type Row } from "./kit";

const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const NOTHING = { enabled: false, connected: false, spotifyName: null, dismissed: false };

beforeEach(() => {
  switchOn();
  claimsFor(testUser.id);
});

function loggedOut() {
  signOut();
  fake().answer("auth:getClaims", { data: null });
}

const status = (row: Row) => rpcRows("my_spotify_status", { rows: [row] });

describe("getMySpotifyStatus", () => {
  it("says connected, with the Spotify name, for someone connected", async () => {
    status({ connected: true, spotify_display_name: "Ben on Spotify", prompt_dismissed: false });
    expect(await getMySpotifyStatus()).toEqual({ enabled: true, connected: true, spotifyName: "Ben on Spotify", dismissed: false });
    expect(fake().callsFor("rpc:my_spotify_status").filter((call) => call.method === "rpc")).toHaveLength(1);
  });

  it("gives no name when Spotify gave none (Settings then says just \"Connected\")", async () => {
    status({ connected: true, spotify_display_name: null, prompt_dismissed: false });
    expect(await getMySpotifyStatus()).toEqual({ enabled: true, connected: true, spotifyName: null, dismissed: false });
  });

  it("says not connected, and whether they chose \"Don't ask again\"", async () => {
    status({ connected: false, spotify_display_name: null, prompt_dismissed: false });
    expect(await getMySpotifyStatus()).toEqual({ enabled: true, connected: false, spotifyName: null, dismissed: false });
    status({ connected: false, spotify_display_name: null, prompt_dismissed: true });
    expect(await getMySpotifyStatus()).toEqual({ enabled: true, connected: false, spotifyName: null, dismissed: true });
  });

  it("is all off, without asking the database, when the switch is off", async () => {
    for (const [label, changes] of OFF_SETTINGS) {
      vi.unstubAllEnvs();
      switchOn(changes);
      status({ connected: true, spotify_display_name: "Ben on Spotify", prompt_dismissed: true });
      expect(await getMySpotifyStatus(), label).toEqual(NOTHING);
    }
    expect(fake().wasCalled("rpc:my_spotify_status")).toBe(false);
  });

  it("is all off for a logged-out visitor", async () => {
    loggedOut();
    status({ connected: true, spotify_display_name: "Ben on Spotify", prompt_dismissed: true });
    expect(await getMySpotifyStatus()).toEqual(NOTHING);
  });

  it("is all off, without throwing, when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpcRows("my_spotify_status", { error: { code: "XX000", message: "down" } });
    expect(await getMySpotifyStatus()).toEqual(NOTHING);
  });
});

describe("dismissSpotifyPrompt (\"Don't ask again\")", () => {
  it("saves it through dismiss_my_spotify_prompt() and says so", async () => {
    expect(await dismissSpotifyPrompt()).toEqual({ saved: true });
    expect(fake().callsFor("rpc:dismiss_my_spotify_prompt")).toHaveLength(1);
  });

  it("says it wasn't saved, without throwing, when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:dismiss_my_spotify_prompt", { error: { code: "XX000", message: "down" } });
    expect(await dismissSpotifyPrompt()).toEqual({ saved: false });
  });

  it("says nothing was saved for a logged-out visitor (whom the database refuses)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    loggedOut();
    fake().answer("rpc:dismiss_my_spotify_prompt", { error: { code: "42501", message: "not signed in" } });
    expect(await dismissSpotifyPrompt()).toEqual({ saved: false });
  });

  it("never writes to profiles directly", async () => {
    expect(await dismissSpotifyPrompt()).toEqual({ saved: true });
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });
});

describe("disconnectSpotify", () => {
  const stored = (userId: string): Row => ({
    user_id: userId,
    spotify_user_id: `spotify-${userId.slice(0, 4)}`,
    spotify_display_name: "Someone",
    scopes: ["user-top-read"],
    access_token: sealToken("ACCESS", TOKEN_KEY),
    refresh_token: sealToken("REFRESH", TOKEN_KEY),
    access_expires_at: new Date().toISOString(),
    authorised_at: new Date().toISOString(),
  });

  it("deletes the person's own connection and its tokens, and says so", async () => {
    const table = connectionsTable([stored(testUser.id)]);
    expect(await disconnectSpotify()).toEqual({ disconnected: true });
    expect(table.rowFor(testUser.id)).toBeUndefined();
  });

  it("leaves everyone else's connection alone", async () => {
    const theirs = stored(OTHER_USER);
    const table = connectionsTable([stored(testUser.id), theirs]);
    expect(await disconnectSpotify()).toEqual({ disconnected: true });
    expect(table.rows).toEqual([theirs]);
  });

  it("deletes nothing for a logged-out visitor", async () => {
    loggedOut();
    const table = connectionsTable([stored(testUser.id), stored(OTHER_USER)]);
    expect(await disconnectSpotify()).toEqual({ disconnected: false });
    expect(table.rows).toHaveLength(2);
    expect(table.writes).toEqual([]);
  });

  it("says it wasn't disconnected, without throwing, when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const table = connectionsTable([stored(testUser.id)]);
    table.failWrites({ code: "XX000", message: "down" });
    expect(await disconnectSpotify()).toEqual({ disconnected: false });
  });
});
