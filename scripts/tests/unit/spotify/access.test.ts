// What a person's Spotify connection can give a lookup (getSpotifyAccess in
// src/features/spotify/session.ts): "not-connected" when the feature is off
// or there's no connection; a token (stored, or refreshed); or "failed",
// with "expired" for invalid_grant or tokens that can't be decrypted (the
// connection removed, as getSpotifyAccessToken does) and "error" for
// anything else (reading the row, a refresh's network error, 429 or 5xx),
// which keeps the connection.
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSpotifyAccess } from "@/features/spotify/session";
import { sealToken } from "@/features/spotify/crypto";
import { testUser } from "../support/user";
import {
  TOKEN_KEY,
  connectionsTable,
  fakeSpotify,
  json,
  switchOff,
  switchOn,
  watchLogs,
  type ConnectionsTable,
  type Row,
  type SpotifyStandIn,
} from "./kit";

const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-17T03:00:00.000Z");
const SECOND = 1000;

let spotify: SpotifyStandIn;
let table: ConnectionsTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  switchOn();
  spotify = fakeSpotify();
  table = connectionsTable();
});

afterEach(() => {
  vi.useRealTimers();
});

function connection(userId: string, left: number, changes: Row = {}, key = TOKEN_KEY): Row {
  return {
    user_id: userId,
    spotify_user_id: `spotify-${userId.slice(0, 4)}`,
    spotify_display_name: "Someone on Spotify",
    scopes: ["user-top-read"],
    access_token: sealToken("ACCESS-STORED", key),
    refresh_token: sealToken("REFRESH-STORED", key),
    access_expires_at: new Date(NOW + left).toISOString(),
    authorised_at: new Date(NOW - 30 * 24 * 60 * 60 * SECOND).toISOString(),
    updated_at: new Date(NOW - 60 * 60 * SECOND).toISOString(),
    ...changes,
  };
}

const refreshed = () =>
  json(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", scope: "user-top-read", expires_in: 3600 });

const quietly = () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
};

describe("not connected", () => {
  it("is not-connected when the switch is off, even with a stored connection, without reading it or asking Spotify", async () => {
    switchOff();
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "not-connected" });
    expect(spotify.sent).toEqual([]);
  });

  it("is not-connected when a setting is missing (the switch counts as off)", async () => {
    switchOn({ SPOTIFY_OAUTH_CLIENT_SECRET: undefined });
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "not-connected" });
    expect(spotify.sent).toEqual([]);
  });

  it("is not-connected for someone with no connection, without asking Spotify", async () => {
    table.rows.push(connection(OTHER_USER, 10 * 60 * SECOND));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "not-connected" });
    expect(spotify.sent).toEqual([]);
  });
});

describe("a usable token", () => {
  it("gives the stored token while it's still valid, without refreshing", async () => {
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "token", token: "ACCESS-STORED" });
    expect(spotify.tokenCalls()).toEqual([]);
  });

  it("gives the person's own token, not someone else's", async () => {
    table.rows.push(connection(OTHER_USER, 10 * 60 * SECOND, { access_token: sealToken("ACCESS-THEIRS", TOKEN_KEY) }));
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "token", token: "ACCESS-STORED" });
    expect(await getSpotifyAccess(OTHER_USER)).toEqual({ kind: "token", token: "ACCESS-THEIRS" });
  });

  it("refreshes a token about to run out, and gives the new one", async () => {
    table.rows.push(connection(testUser.id, 30 * SECOND));
    spotify.token(refreshed());
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "token", token: "ACCESS-REFRESHED" });
    expect(spotify.tokenCalls()).toHaveLength(1);
  });
});

describe("a connection that can't give a token", () => {
  it("fails as expired when the refresh gets invalid_grant, and removes the connection", async () => {
    quietly();
    const theirs = connection(OTHER_USER, 0);
    table.rows.push({ ...theirs });
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant", error_description: "Refresh token revoked" }));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "failed", reason: "expired" });
    expect(table.rowFor(testUser.id)).toBeUndefined();
    expect(table.rowFor(OTHER_USER)).toEqual(theirs);
  });

  it("is not-connected on the next lookup once the connection is removed", async () => {
    quietly();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant" }));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "failed", reason: "expired" });
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "not-connected" });
  });

  it("fails as expired when the tokens can't be decrypted, and removes the connection", async () => {
    quietly();
    const oldKey = randomBytes(32).toString("base64");
    for (const left of [10 * 60 * SECOND, 0]) {
      table.rows.length = 0;
      table.rows.push(connection(testUser.id, left, {}, oldKey));
      expect(await getSpotifyAccess(testUser.id), String(left)).toEqual({ kind: "failed", reason: "expired" });
      expect(table.rowFor(testUser.id), String(left)).toBeUndefined();
    }
  });

  it("fails as error on a refresh's network error, 429 or 5xx, and keeps the connection", async () => {
    quietly();
    const failures = [
      ["network", "network" as const],
      ["429", json(429, { error: "rate_limited" })],
      ["500", json(500, {})],
      ["503", json(503, { error: "unavailable" })],
    ] as const;
    for (const [label, reply] of failures) {
      const row = connection(testUser.id, 0);
      table.rows.length = 0;
      table.rows.push({ ...row });
      spotify.token(reply);
      expect(await getSpotifyAccess(testUser.id), label).toEqual({ kind: "failed", reason: "error" });
      expect(table.rowFor(testUser.id), label).toEqual(row);
    }
  });

  it("fails as error when the connection can't be read", async () => {
    quietly();
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    table.failReads({ code: "XX000", message: "down" });
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "failed", reason: "error" });
    expect(spotify.sent).toEqual([]);
  });

  it("never logs a token", async () => {
    const logs = watchLogs();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "failed", reason: "error" });
    spotify.token(json(400, { error: "invalid_grant" }));
    expect(await getSpotifyAccess(testUser.id)).toEqual({ kind: "failed", reason: "expired" });
    for (const secret of ["ACCESS-STORED", "REFRESH-STORED", TOKEN_KEY]) {
      expect(logs.text(), secret).not.toContain(secret);
    }
  });
});
