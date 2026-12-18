// Connecting Spotify, the start (GET /api/spotify/connect): for a signed-in
// person, a short-lived httpOnly cookie with a new random state, then off to
// Spotify's consent page. Logged out goes to /login, and with the switch off
// the address doesn't exist (404).
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/spotify/connect/route";
import { SPOTIFY_SCOPES } from "@/features/spotify/config";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";
import {
  CLIENT_ID,
  CLIENT_SECRET,
  FULL_SCOPE,
  OFF_SETTINGS,
  ORIGIN,
  REDIRECT_URI,
  TOKEN_KEY,
  claimsFor,
  fakeSpotify,
  redirectOf,
  scopeList,
  stateCookie,
  switchOn,
  watchLogs,
} from "./kit";

const connect = (query = "?next=/settings") => GET(new NextRequest(`${ORIGIN}/api/spotify/connect${query}`));

beforeEach(() => {
  switchOn();
  claimsFor(testUser.id);
});

describe("GET /api/spotify/connect, signed in", () => {
  it("redirects (302 or 307) to Spotify's authorise page", async () => {
    const response = await connect();
    expect([302, 307]).toContain(response.status);
    const to = redirectOf(response);
    expect(to?.origin).toBe("https://accounts.spotify.com");
    expect(to?.pathname).toBe("/authorize");
  });

  it("asks for a code for Radia's client, with the redirect address and every permission in SPOTIFY_SCOPES", async () => {
    const query = redirectOf(await connect())?.searchParams;
    expect(query?.get("client_id")).toBe(CLIENT_ID);
    expect(query?.get("response_type")).toBe("code");
    expect(query?.get("redirect_uri")).toBe(REDIRECT_URI);
    // The exact list is checked in scopes.test.ts.
    expect(scopeList(query?.get("scope"))).toEqual(scopeList(SPOTIFY_SCOPES.join(" ")));
    expect(scopeList(query?.get("scope"))).toEqual(expect.arrayContaining(scopeList(`${FULL_SCOPE} playlist-read-private`)));
  });

  it("sends a new random state of at least 128 bits each time", async () => {
    const states = [];
    for (let time = 0; time < 3; time += 1) states.push(redirectOf(await connect())?.searchParams.get("state") ?? "");
    for (const state of states) {
      expect(state).toMatch(/^[A-Za-z0-9_-]+$/);
      // Hex carries 4 bits a character, base64url 6.
      const bits = /^[0-9a-f]+$/i.test(state) ? state.length * 4 : state.length * 6;
      expect(bits, state).toBeGreaterThanOrEqual(128);
    }
    expect(new Set(states).size).toBe(3);
  });

  it("sets the radia_spotify_oauth cookie: httpOnly, SameSite=Lax, for 10 minutes", async () => {
    const before = Date.now();
    const cookie = stateCookie(await connect());
    expect(cookie, "a Set-Cookie for radia_spotify_oauth").toBeDefined();
    expect(cookie?.value.length).toBeGreaterThan(0);
    expect(cookie?.attributes).toHaveProperty("httponly");
    expect(cookie?.attributes.samesite?.toLowerCase()).toBe("lax");
    const maxAge = cookie?.attributes["max-age"];
    if (maxAge !== undefined) {
      expect(Number(maxAge)).toBe(600);
    } else {
      const expires = Date.parse(cookie?.attributes.expires ?? "");
      expect(expires - before).toBeGreaterThan(590_000);
      expect(expires - before).toBeLessThan(610_000);
    }
  });

  it("puts a different cookie with each new state", async () => {
    const first = stateCookie(await connect());
    const second = stateCookie(await connect());
    expect(first?.value).toBeTruthy();
    expect(second?.value).toBeTruthy();
    expect(first?.value).not.toBe(second?.value);
  });

  it("never puts the client secret or the token key in the address, and logs neither", async () => {
    const logs = watchLogs();
    const response = await connect();
    const location = response.headers.get("location") ?? "";
    expect(location).toMatch(/^https:\/\/accounts\.spotify\.com\/authorize\?/);
    for (const secret of [CLIENT_SECRET, TOKEN_KEY, encodeURIComponent(TOKEN_KEY)]) {
      expect(location).not.toContain(secret);
      expect(logs.text()).not.toContain(secret);
    }
  });

  it("doesn't talk to Spotify or the database yet", async () => {
    const spotify = fakeSpotify();
    const response = await connect();
    expect(redirectOf(response)?.origin).toBe("https://accounts.spotify.com");
    expect(spotify.sent).toEqual([]);
    expect(fake().calls.filter((call) => call.key.startsWith("table:") || call.key.startsWith("rpc:"))).toEqual([]);
  });
});

describe("GET /api/spotify/connect, logged out", () => {
  it("sends a logged-out visitor to /login, with no cookie and nothing for Spotify", async () => {
    signOut();
    fake().answer("auth:getClaims", { data: null });
    const response = await connect();
    const to = redirectOf(response);
    expect(to?.origin).toBe(ORIGIN);
    expect(to?.pathname).toBe("/login");
    expect(stateCookie(response)?.value ?? "").toBe("");
  });
});

describe("GET /api/spotify/connect, switched off", () => {
  it("answers 404 when any setting is missing or the switch isn't \"true\"", async () => {
    for (const [label, changes] of OFF_SETTINGS) {
      vi.unstubAllEnvs();
      switchOn(changes);
      const response = await connect();
      expect(response.status, label).toBe(404);
      expect(stateCookie(response), label).toBeUndefined();
    }
  });

  it("answers 404 to a logged-out visitor too", async () => {
    switchOn({ SPOTIFY_OAUTH_ENABLED: "false" });
    signOut();
    fake().answer("auth:getClaims", { data: null });
    expect((await connect()).status).toBe(404);
  });
});
