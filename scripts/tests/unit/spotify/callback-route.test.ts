// Connecting Spotify, coming back (GET /api/spotify/callback). Each test
// starts at GET /api/spotify/connect, as the browser does, and brings its
// cookie and state back here. On success the code is swapped at Spotify's
// token endpoint, /v1/me says who they are on Spotify, and the connection is
// saved with both tokens encrypted. Every outcome goes back to `next` with
// spotify=<result>, and clears the cookie.
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as connectGET } from "@/app/api/spotify/connect/route";
import { GET as callbackGET } from "@/app/api/spotify/callback/route";
import { openToken, sealToken } from "@/features/spotify/crypto";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { signOut, testUser } from "../support/user";
import {
  CLIENT_SECRET,
  OFF_SETTINGS,
  ORIGIN,
  REDIRECT_URI,
  STATE_COOKIE,
  TOKEN_KEY,
  basicAuth,
  claimsFor,
  clearsStateCookie,
  connectionsTable,
  fakeSpotify,
  formFields,
  json,
  redirectOf,
  scopeList,
  stateCookie,
  switchOn,
  timeOf,
  watchLogs,
  type ConnectionsTable,
  type SpotifyStandIn,
} from "./kit";

const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-17T03:00:00.000Z");
const CODE = "AQBspotify-auth-code-123";
const RAW = ["ACCESS-NEW-111", "REFRESH-NEW-222"];

let spotify: SpotifyStandIn;
let table: ConnectionsTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  switchOn();
  claimsFor(testUser.id);
  spotify = fakeSpotify();
  table = connectionsTable();
});

afterEach(() => {
  vi.useRealTimers();
});

type Started = { state: string; cookie: string | null };

// GET /api/spotify/connect, as the browser would: the state Spotify will
// send back, and the cookie the browser keeps.
async function start(next?: string): Promise<Started> {
  const query = next === undefined ? "" : `?next=${encodeURIComponent(next)}`;
  const response = await connectGET(new NextRequest(`${ORIGIN}/api/spotify/connect${query}`));
  const state = redirectOf(response)?.searchParams.get("state") ?? "";
  return { state, cookie: stateCookie(response)?.value ?? null };
}

// GET /api/spotify/callback with this query, carrying the cookie (if any)
// both in the request and in next/headers' cookies().
async function back(query: Record<string, string>, cookie: string | null): Promise<Response> {
  nextState.cookies = new Map();
  const headers: Record<string, string> = {};
  if (cookie !== null) {
    headers.cookie = `${STATE_COOKIE}=${cookie}`;
    let decoded = cookie;
    try {
      decoded = decodeURIComponent(cookie);
    } catch {
      // Kept as it was.
    }
    nextState.cookies.set(STATE_COOKIE, decoded);
  }
  const address = `${ORIGIN}/api/spotify/callback?${new URLSearchParams(query)}`;
  return callbackGET(new NextRequest(address, { headers }));
}

// Spotify sending them back with a code, for the connect just started.
const withCode = (started: Started, code = CODE) => back({ code, state: started.state }, started.cookie);

// Where on Radia it went, and the spotify=<result> it carries.
function outcome(response: Response) {
  const to = redirectOf(response);
  if (!to) return { status: response.status, path: null, result: null, rest: null };
  const rest = new URLSearchParams(to.search);
  const result = rest.get("spotify");
  rest.delete("spotify");
  return {
    status: response.status,
    origin: to.origin,
    path: to.pathname,
    result,
    rest: rest.toString(),
  };
}

const expectNothingSaved = () => {
  expect(table.rows).toEqual([]);
  expect(table.writes.filter((write) => write.operation !== "delete")).toEqual([]);
};

describe("a successful connection", () => {
  it("goes back to next with spotify=connected, and clears the cookie", async () => {
    const response = await withCode(await start("/settings"));
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "connected", rest: "" });
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("swaps the code at the token endpoint with Basic auth, the code and the same redirect address", async () => {
    await withCode(await start("/settings"));
    const [swap] = spotify.tokenCalls();
    expect(spotify.tokenCalls()).toHaveLength(1);
    expect(swap.method).toBe("POST");
    expect(swap.headers.get("authorization")).toBe(basicAuth());
    expect(swap.headers.get("content-type")).toMatch(/^application\/x-www-form-urlencoded/);
    expect(formFields(swap.body)).toMatchObject({
      grant_type: "authorization_code",
      code: CODE,
      redirect_uri: REDIRECT_URI,
    });
  });

  it("reads /v1/me with the new access token", async () => {
    await withCode(await start("/settings"));
    const [me] = spotify.meCalls();
    expect(spotify.meCalls()).toHaveLength(1);
    expect(me.method).toBe("GET");
    expect(me.headers.get("authorization")).toBe("Bearer ACCESS-NEW-111");
  });

  it("saves the connection for the signed-in person: Spotify ID, name, granted scopes and times", async () => {
    await withCode(await start("/settings"));
    expect(table.rows).toHaveLength(1);
    const row = table.rowFor(testUser.id);
    expect(row?.spotify_user_id).toBe("spotify-user-1");
    expect(row?.spotify_display_name).toBe("Ben on Spotify");
    expect(scopeList(row?.scopes)).toEqual(
      [
        "playlist-modify-private",
        "playlist-modify-public",
        "user-library-read",
        "user-read-currently-playing",
        "user-read-recently-played",
        "user-top-read",
      ],
    );
    expect(timeOf(row?.access_expires_at)).toBe(NOW + 3600 * 1000);
    expect(timeOf(row?.authorised_at)).toBe(NOW);
  });

  it("stores both tokens encrypted with SPOTIFY_TOKEN_KEY, never as they came", async () => {
    await withCode(await start("/settings"));
    const row = table.rowFor(testUser.id);
    expect(openToken(String(row?.access_token), TOKEN_KEY)).toBe("ACCESS-NEW-111");
    expect(openToken(String(row?.refresh_token), TOKEN_KEY)).toBe("REFRESH-NEW-222");
    const written = JSON.stringify(table.writes);
    for (const raw of RAW) expect(written).not.toContain(raw);
    const everythingSent = JSON.stringify(fake().calls);
    for (const raw of RAW) expect(everythingSent).not.toContain(raw);
  });

  it("saves a null name when Spotify gives none", async () => {
    spotify.me(json(200, { id: "spotify-user-1", display_name: null, images: [] }));
    const response = await withCode(await start("/settings"));
    expect(outcome(response).result).toBe("connected");
    expect(table.rowFor(testUser.id)?.spotify_display_name).toBeNull();
  });

  it("saves only the scopes Spotify granted, and still succeeds", async () => {
    spotify.token(
      json(200, {
        access_token: "ACCESS-NEW-111",
        token_type: "Bearer",
        scope: "user-top-read user-read-recently-played",
        expires_in: 3600,
        refresh_token: "REFRESH-NEW-222",
      }),
    );
    const response = await withCode(await start("/settings"));
    expect(outcome(response).result).toBe("connected");
    expect(scopeList(table.rowFor(testUser.id)?.scopes)).toEqual(["user-read-recently-played", "user-top-read"]);
  });

  it("connecting again replaces the person's own connection and resets when they authorised", async () => {
    const longAgo = new Date(NOW - 200 * 24 * 60 * 60 * 1000).toISOString();
    table.rows.push({
      user_id: testUser.id,
      spotify_user_id: "spotify-user-1",
      spotify_display_name: "Old name",
      scopes: ["user-top-read"],
      access_token: sealToken("ACCESS-OLD", TOKEN_KEY),
      refresh_token: sealToken("REFRESH-OLD", TOKEN_KEY),
      access_expires_at: longAgo,
      authorised_at: longAgo,
      updated_at: longAgo,
    });
    const response = await withCode(await start("/settings"));
    expect(outcome(response).result).toBe("connected");
    expect(table.rows).toHaveLength(1);
    const row = table.rowFor(testUser.id);
    expect(timeOf(row?.authorised_at)).toBe(NOW);
    expect(row?.spotify_display_name).toBe("Ben on Spotify");
    expect(scopeList(row?.scopes)).toHaveLength(6);
    expect(openToken(String(row?.access_token), TOKEN_KEY)).toBe("ACCESS-NEW-111");
    expect(openToken(String(row?.refresh_token), TOKEN_KEY)).toBe("REFRESH-NEW-222");
  });

  it("connecting a different Spotify account replaces the person's own connection", async () => {
    table.rows.push({
      user_id: testUser.id,
      spotify_user_id: "spotify-user-old",
      spotify_display_name: "Old account",
      scopes: ["user-top-read"],
      access_token: sealToken("ACCESS-OLD", TOKEN_KEY),
      refresh_token: sealToken("REFRESH-OLD", TOKEN_KEY),
      access_expires_at: new Date(NOW - 1000).toISOString(),
      authorised_at: new Date(NOW - 1000).toISOString(),
    });
    const response = await withCode(await start("/settings"));
    expect(outcome(response).result).toBe("connected");
    expect(table.rows).toHaveLength(1);
    expect(table.rowFor(testUser.id)?.spotify_user_id).toBe("spotify-user-1");
  });

  it("still works within the cookie's 10 minutes", async () => {
    const started = await start("/settings");
    vi.setSystemTime(NOW + 9 * 60 * 1000);
    expect(outcome(await withCode(started)).result).toBe("connected");
  });
});

describe("where it goes back to", () => {
  it("adds spotify=connected to a next that already has a query", async () => {
    const response = await withCode(await start("/people?tab=groups"));
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/people", result: "connected", rest: "tab=groups" });
  });

  it("goes Home when the connect had no next", async () => {
    const response = await withCode(await start());
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/", result: "connected", rest: "" });
  });

  it("goes Home, on Radia, when next was off-site, protocol-relative, a backslash trick or the connect address", async () => {
    for (const next of [
      "//evil.example",
      "https://evil.example/settings",
      "/\\evil.example",
      "javascript:alert(1)",
      "/api/spotify/connect",
      "/api/spotify/connect?next=/settings",
    ]) {
      table.rows.length = 0;
      const response = await withCode(await start(next));
      expect(outcome(response), next).toMatchObject({ origin: ORIGIN, path: "/", result: "connected", rest: "" });
    }
  });
});

describe("when it doesn't work", () => {
  it("Cancel on Spotify (access_denied): spotify=denied, nothing swapped or saved, cookie cleared", async () => {
    const started = await start("/settings");
    const response = await back({ error: "access_denied", state: started.state }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "denied" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("a state that doesn't match the cookie: spotify=error, nothing swapped", async () => {
    const started = await start("/settings");
    const response = await back({ code: CODE, state: `${started.state}x` }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("the state of one connect with the cookie of another: spotify=error, nothing swapped", async () => {
    const first = await start("/settings");
    const second = await start("/settings");
    expect(first.state).not.toBe(second.state);
    const response = await back({ code: CODE, state: first.state }, second.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
  });

  it("no state in the address: spotify=error, nothing swapped", async () => {
    const started = await start("/settings");
    const response = await back({ code: CODE }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("no cookie: spotify=error on Radia's Home, nothing swapped", async () => {
    const started = await start("/settings");
    const response = await back({ code: CODE, state: started.state }, null);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/", result: "error" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
  });

  it("access_denied without the matching state is an error, not a denial", async () => {
    const started = await start("/settings");
    const response = await back({ error: "access_denied", state: "not-the-state" }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(spotify.sent).toEqual([]);
  });

  it("a cookie older than 10 minutes: spotify=error, nothing swapped", async () => {
    const started = await start("/settings");
    vi.setSystemTime(NOW + 11 * 60 * 1000);
    const response = await withCode(started);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("another error from Spotify (not access_denied): spotify=error, nothing swapped", async () => {
    const started = await start("/settings");
    const response = await back({ error: "server_error", state: started.state }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "error" });
    expect(spotify.sent).toEqual([]);
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("neither a code nor an error: spotify=error, nothing swapped", async () => {
    const started = await start("/settings");
    const response = await back({ state: started.state }, started.cookie);
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "error" });
    expect(spotify.sent).toEqual([]);
  });

  it("a Spotify account already connected to another Radia account: spotify=taken, nothing saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const theirs = {
      user_id: OTHER_USER,
      spotify_user_id: "spotify-user-1",
      spotify_display_name: "Ben on Spotify",
      scopes: ["user-top-read"],
      access_token: sealToken("ACCESS-THEIRS", TOKEN_KEY),
      refresh_token: sealToken("REFRESH-THEIRS", TOKEN_KEY),
      access_expires_at: new Date(NOW + 1000).toISOString(),
      authorised_at: new Date(NOW - 1000).toISOString(),
    };
    table.rows.push({ ...theirs });
    const response = await withCode(await start("/settings"));
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "taken" });
    expect(table.rows).toEqual([theirs]);
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("/v1/me answers 403 (not one of the app's allowed users): spotify=not-allowed, nothing saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    spotify.me(json(403, { error: { status: 403, message: "User not registered in the Developer Dashboard" } }));
    const response = await withCode(await start("/settings"));
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "not-allowed" });
    expectNothingSaved();
    expect(clearsStateCookie(response)).toBe(true);
  });

  it("any other failure (network, 429, 5xx, a bad answer): spotify=error, nothing saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const goodToken = json(200, {
      access_token: "ACCESS-NEW-111",
      token_type: "Bearer",
      scope: "user-top-read",
      expires_in: 3600,
      refresh_token: "REFRESH-NEW-222",
    });
    const goodMe = json(200, { id: "spotify-user-1", display_name: "Ben on Spotify", images: [] });
    const failures: [string, () => void][] = [
      ["the token swap's network fails", () => spotify.token("network")],
      ["the token swap gets 429", () => spotify.token(json(429, { error: "rate_limited" }))],
      ["the token swap gets 500", () => spotify.token(json(500, { error: "server_error" }))],
      ["the token swap gets 503", () => spotify.token(json(503, {}))],
      ["the token swap's answer has no access token", () => spotify.token(json(200, { token_type: "Bearer", expires_in: 3600 }))],
      ["/v1/me's network fails", () => { spotify.token(goodToken); spotify.me("network"); }],
      ["/v1/me gets 429", () => { spotify.token(goodToken); spotify.me(json(429, {})); }],
      ["/v1/me gets 500", () => { spotify.token(goodToken); spotify.me(json(500, {})); }],
      ["/v1/me's answer has no id", () => { spotify.token(goodToken); spotify.me(json(200, { display_name: "Ben" })); }],
    ];
    for (const [label, arrange] of failures) {
      spotify.token(goodToken);
      spotify.me(goodMe);
      arrange();
      const response = await withCode(await start("/settings"));
      expect(outcome(response), label).toMatchObject({ origin: ORIGIN, path: "/settings", result: "error" });
      expect(table.rows, label).toEqual([]);
      expect(clearsStateCookie(response), label).toBe(true);
    }
  });

  it("saving fails in the database: spotify=error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    table.failWrites({ code: "XX000", message: "down" });
    const response = await withCode(await start("/settings"));
    expect(outcome(response)).toMatchObject({ origin: ORIGIN, path: "/settings", result: "error" });
    expect(table.rows).toEqual([]);
  });

  it("the same code coming back twice: the second swap fails at Spotify, spotify=error, the connection unchanged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const started = await start("/settings");
    expect(outcome(await withCode(started)).result).toBe("connected");
    const saved = structuredClone(table.rows);
    expect(saved).toHaveLength(1);
    spotify.token(json(400, { error: "invalid_grant", error_description: "Invalid authorization code" }));
    const again = await withCode(started);
    expect(outcome(again)).toMatchObject({ origin: ORIGIN, result: "error" });
    expect(table.rows).toEqual(saved);
  });
});

describe("signed out", () => {
  it("signing out between connect and callback sends them to /login and saves nothing", async () => {
    const started = await start("/settings");
    signOut();
    fake().answer("auth:getClaims", { data: null });
    const response = await withCode(started);
    const to = redirectOf(response);
    expect(to?.origin).toBe(ORIGIN);
    expect(to?.pathname).toBe("/login");
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
  });
});

describe("keeping secrets out of addresses and logs", () => {
  it("never puts the code, a token or the secret in the address it sends them to, or in the logs", async () => {
    const logs = watchLogs();
    const secrets = [CODE, ...RAW, CLIENT_SECRET, TOKEN_KEY];
    const runs: [string, () => void][] = [
      ["success", () => {}],
      ["/v1/me 403", () => spotify.me(json(403, {}))],
      ["/v1/me 500", () => spotify.me(json(500, {}))],
      ["token 400", () => spotify.token(json(400, { error: "invalid_grant" }))],
      ["token 500", () => spotify.token(json(500, {}))],
    ];
    const results: string[] = [];
    for (const [label, arrange] of runs) {
      table.rows.length = 0;
      arrange();
      const response = await withCode(await start("/settings"));
      const location = response.headers.get("location") ?? "";
      results.push(outcome(response).result ?? "none");
      for (const secret of secrets) expect(location, `${label}: ${secret}`).not.toContain(secret);
    }
    expect(results).toEqual(["connected", "not-allowed", "error", "error", "error"]);
    for (const secret of secrets) expect(logs.text(), secret).not.toContain(secret);
  });
});

describe("switched off", () => {
  it("answers 404 when any setting is missing or the switch isn't \"true\", and swaps nothing", async () => {
    const started = await start("/settings");
    expect(started.state).not.toBe("");
    for (const [label, changes] of OFF_SETTINGS) {
      vi.unstubAllEnvs();
      switchOn(changes);
      const response = await withCode(started);
      expect(response.status, label).toBe(404);
    }
    expect(spotify.sent).toEqual([]);
    expectNothingSaved();
  });
});
