// Using the connection (getSpotifyAccessToken in src/features/spotify/session.ts):
// the stored access token while it has more than 60 seconds left, otherwise a
// refresh. A refresh saves the new access token and expiry, and a new refresh
// token only if Spotify sent one. invalid_grant (expired after 6 months, or
// revoked) and tokens that can't be decrypted delete the connection; network
// errors, 429 and 5xx keep it. Every failure gives null.
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSpotifyAccessToken } from "@/features/spotify/session";
import { openToken, sealToken } from "@/features/spotify/crypto";
import { testUser } from "../support/user";
import {
  CLIENT_SECRET,
  TOKEN_KEY,
  basicAuth,
  connectionsTable,
  fakeSpotify,
  formFields,
  json,
  switchOn,
  timeOf,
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

// A stored connection whose access token has `left` milliseconds to go.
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

const refreshed = (body: Record<string, unknown> = {}) =>
  json(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", scope: "user-top-read", expires_in: 3600, ...body });

const opened = (value: unknown) => openToken(String(value), TOKEN_KEY);

describe("a stored token with time left", () => {
  it("gives the stored access token without asking Spotify, when it has more than 60 seconds left", async () => {
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-STORED");
    table.rows.length = 0;
    table.rows.push(connection(testUser.id, 61 * SECOND));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-STORED");
    expect(spotify.sent).toEqual([]);
  });

  it("gives the token of the person asked for, not someone else's", async () => {
    table.rows.push(connection(OTHER_USER, 10 * 60 * SECOND, { access_token: sealToken("ACCESS-THEIRS", TOKEN_KEY) }));
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-STORED");
    expect(await getSpotifyAccessToken(OTHER_USER)).toBe("ACCESS-THEIRS");
  });
});

describe("refreshing", () => {
  it("refreshes a token with 60 seconds or less left, or already expired", async () => {
    for (const left of [59 * SECOND, 30 * SECOND, -60 * 60 * SECOND]) {
      table.rows.length = 0;
      table.rows.push(connection(testUser.id, left));
      spotify.token(refreshed());
      expect(await getSpotifyAccessToken(testUser.id), String(left)).toBe("ACCESS-REFRESHED");
    }
    expect(spotify.tokenCalls()).toHaveLength(3);
  });

  it("asks the token endpoint with Basic auth, grant_type=refresh_token and the stored refresh token", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed());
    await getSpotifyAccessToken(testUser.id);
    const [refresh] = spotify.tokenCalls();
    expect(spotify.tokenCalls()).toHaveLength(1);
    expect(refresh.method).toBe("POST");
    expect(refresh.url.split("?")[0]).toBe("https://accounts.spotify.com/api/token");
    expect(refresh.headers.get("authorization")).toBe(basicAuth());
    expect(formFields(refresh.body)).toMatchObject({ grant_type: "refresh_token", refresh_token: "REFRESH-STORED" });
    expect(refresh.body).not.toContain(CLIENT_SECRET);
  });

  it("saves the new access token (encrypted) and its expiry", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed({ expires_in: 3600 }));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    const row = table.rowFor(testUser.id);
    expect(opened(row?.access_token)).toBe("ACCESS-REFRESHED");
    expect(timeOf(row?.access_expires_at)).toBe(NOW + 3600 * SECOND);
    expect(JSON.stringify(table.writes)).not.toContain("ACCESS-REFRESHED");
  });

  it("keeps the old refresh token when Spotify sends none", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed());
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    expect(opened(table.rowFor(testUser.id)?.refresh_token)).toBe("REFRESH-STORED");
  });

  it("never replaces the refresh token with an empty one", async () => {
    for (const refresh_token of ["", null]) {
      table.rows.length = 0;
      table.rows.push(connection(testUser.id, 0));
      spotify.token(refreshed({ refresh_token }));
      expect(await getSpotifyAccessToken(testUser.id), String(refresh_token)).toBe("ACCESS-REFRESHED");
      expect(opened(table.rowFor(testUser.id)?.refresh_token), String(refresh_token)).toBe("REFRESH-STORED");
    }
  });

  it("saves a new refresh token (encrypted) when Spotify sends one", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed({ refresh_token: "REFRESH-ROTATED" }));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    expect(opened(table.rowFor(testUser.id)?.refresh_token)).toBe("REFRESH-ROTATED");
    expect(JSON.stringify(table.writes)).not.toContain("REFRESH-ROTATED");
  });

  it("doesn't reset when they authorised (the 6 months still run from then)", async () => {
    const row = connection(testUser.id, 0);
    table.rows.push(row);
    spotify.token(refreshed({ refresh_token: "REFRESH-ROTATED" }));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    expect(table.rowFor(testUser.id)?.authorised_at).toBe(row.authorised_at);
  });

  it("changes only the person's own connection", async () => {
    const theirs = connection(OTHER_USER, 0);
    table.rows.push({ ...theirs });
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed({ refresh_token: "REFRESH-ROTATED" }));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    expect(table.rowFor(OTHER_USER)).toEqual(theirs);
  });

  it("never logs a token or the secret", async () => {
    const logs = watchLogs();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(refreshed({ refresh_token: "REFRESH-ROTATED" }));
    expect(await getSpotifyAccessToken(testUser.id)).toBe("ACCESS-REFRESHED");
    spotify.token(json(500, {}));
    table.rows.length = 0;
    table.rows.push(connection(testUser.id, 0));
    await getSpotifyAccessToken(testUser.id);
    for (const secret of ["ACCESS-REFRESHED", "REFRESH-ROTATED", "REFRESH-STORED", "ACCESS-STORED", CLIENT_SECRET, TOKEN_KEY]) {
      expect(logs.text(), secret).not.toContain(secret);
    }
  });
});

describe("when the connection can't be used", () => {
  it("deletes the connection and gives null when the refresh gets invalid_grant", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const theirs = connection(OTHER_USER, 0);
    table.rows.push({ ...theirs });
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant", error_description: "Refresh token revoked" }));
    expect(await getSpotifyAccessToken(testUser.id)).toBeNull();
    expect(spotify.tokenCalls()).toHaveLength(1);
    expect(table.rowFor(testUser.id)).toBeUndefined();
    expect(table.rowFor(OTHER_USER)).toEqual(theirs);
  });

  it("keeps the connection and gives null on a network error, 429 or 5xx", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const failures = [
      ["network", "network" as const],
      ["429", json(429, { error: "rate_limited" })],
      ["500", json(500, {})],
      ["502", json(502, {})],
      ["503", json(503, { error: "unavailable" })],
    ] as const;
    for (const [label, reply] of failures) {
      const row = connection(testUser.id, 0);
      table.rows.length = 0;
      table.rows.push({ ...row });
      const before = spotify.tokenCalls().length;
      spotify.token(reply);
      expect(await getSpotifyAccessToken(testUser.id), label).toBeNull();
      expect(spotify.tokenCalls().length, `${label}: it tried to refresh`).toBe(before + 1);
      expect(table.rowFor(testUser.id), label).toEqual(row);
    }
  });

  it("gives null for someone with no connection, without asking Spotify", async () => {
    table.rows.push(connection(OTHER_USER, 10 * 60 * SECOND));
    expect(await getSpotifyAccessToken(OTHER_USER)).toBe("ACCESS-STORED");
    expect(await getSpotifyAccessToken(testUser.id)).toBeNull();
    expect(spotify.sent).toEqual([]);
  });

  it("deletes the connection and gives null when its tokens can't be decrypted (SPOTIFY_TOKEN_KEY changed)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const oldKey = randomBytes(32).toString("base64");
    for (const left of [10 * 60 * SECOND, 0]) {
      table.rows.length = 0;
      table.rows.push(connection(testUser.id, left, {}, oldKey));
      expect(await getSpotifyAccessToken(testUser.id), String(left)).toBeNull();
      expect(table.rowFor(testUser.id), String(left)).toBeUndefined();
    }
  });
});
