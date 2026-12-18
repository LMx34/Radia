// Connecting Spotify, the OAuth helpers (src/features/spotify/oauth.ts): the
// address of Spotify's consent page, reading what Spotify sends back to the
// callback (checking the state), and keeping "next" to a path on Radia.
import { describe, expect, it } from "vitest";
import { authoriseUrl, readCallback, safeNext } from "@/features/spotify/oauth";
import { CLIENT_ID, CLIENT_SECRET, FULL_SCOPE, REDIRECT_URI, TOKEN_KEY, scopeList } from "./kit";

const settings = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUri: REDIRECT_URI, tokenKey: TOKEN_KEY };
const STATE = "Zq3v8sJ0p1Xr2Lm5Nk7Wb9Yc4Td6Fh8";

const params = (values: Record<string, string>) => new URLSearchParams(values);

describe("authoriseUrl", () => {
  it("is Spotify's authorise page", () => {
    const url = new URL(authoriseUrl(settings, STATE) || "about:blank");
    expect(url.origin + url.pathname).toBe("https://accounts.spotify.com/authorize");
  });

  it("asks for a code for Radia's client, coming back to the redirect address with the state given", () => {
    const query = new URL(authoriseUrl(settings, STATE) || "about:blank").searchParams;
    expect(query.get("client_id")).toBe(CLIENT_ID);
    expect(query.get("response_type")).toBe("code");
    expect(query.get("redirect_uri")).toBe(REDIRECT_URI);
    expect(query.get("state")).toBe(STATE);
  });

  it("asks for exactly the eight permissions (with playlist-read-private and ugc-image-upload), joined by spaces", () => {
    const query = new URL(authoriseUrl(settings, STATE) || "about:blank").searchParams;
    expect(query.get("scope")).toMatch(/^\S+( \S+)*$/);
    expect(scopeList(query.get("scope"))).toEqual(scopeList(`${FULL_SCOPE} playlist-read-private ugc-image-upload`));
  });

  it("never carries the client secret or the token key", () => {
    const address = authoriseUrl(settings, STATE);
    expect(address).toMatch(/^https:\/\/accounts\.spotify\.com\/authorize\?/);
    expect(address).not.toContain(CLIENT_SECRET);
    expect(address).not.toContain(encodeURIComponent(TOKEN_KEY));
    expect(address).not.toContain(TOKEN_KEY);
  });
});

describe("readCallback", () => {
  it("gives the code when the state matches", () => {
    expect(readCallback(params({ code: "the-code", state: STATE }), STATE)).toEqual({ kind: "code", code: "the-code" });
  });

  it("says denied when Spotify sends access_denied with the matching state (they pressed Cancel)", () => {
    expect(readCallback(params({ error: "access_denied", state: STATE }), STATE)).toEqual({ kind: "denied" });
  });

  it("is invalid when access_denied comes with a state that doesn't match, or none", () => {
    expect(readCallback(params({ error: "access_denied", state: STATE }), STATE)).toEqual({ kind: "denied" });
    expect(readCallback(params({ error: "access_denied", state: "something-else" }), STATE)).toEqual({ kind: "invalid" });
    expect(readCallback(params({ error: "access_denied" }), STATE)).toEqual({ kind: "invalid" });
    expect(readCallback(params({ error: "access_denied", state: STATE }), null)).toEqual({ kind: "invalid" });
  });

  it("is invalid when the state doesn't match the one expected", () => {
    expect(readCallback(params({ code: "the-code", state: STATE }), STATE)).toEqual({ kind: "code", code: "the-code" });
    expect(readCallback(params({ code: "the-code", state: `${STATE}x` }), STATE)).toEqual({ kind: "invalid" });
    expect(readCallback(params({ code: "the-code", state: STATE.slice(1) }), STATE)).toEqual({ kind: "invalid" });
  });

  it("is invalid when the state is missing from the address", () => {
    expect(readCallback(params({ code: "the-code" }), STATE)).toEqual({ kind: "invalid" });
    expect(readCallback(params({ code: "the-code", state: "" }), STATE)).toEqual({ kind: "invalid" });
  });

  it("is invalid when no state was expected (no cookie), whatever the address says", () => {
    for (const expectedState of [null, undefined, ""]) {
      expect(readCallback(params({ code: "the-code", state: STATE }), expectedState), String(expectedState)).toEqual({
        kind: "invalid",
      });
    }
    expect(readCallback(params({ code: "the-code", state: "" }), "")).toEqual({ kind: "invalid" });
  });

  it("is invalid with the matching state but neither a code nor an error", () => {
    expect(readCallback(params({ state: STATE }), STATE)).toEqual({ kind: "invalid" });
  });
});

describe("safeNext", () => {
  it("keeps a path on Radia, with its query", () => {
    expect(safeNext("/")).toBe("/");
    expect(safeNext("/settings")).toBe("/settings");
    expect(safeNext("/people?tab=groups")).toBe("/people?tab=groups");
  });

  it("makes nothing into /", () => {
    expect(safeNext("/settings")).toBe("/settings");
    for (const next of [null, undefined, ""]) expect(safeNext(next), String(next)).toBe("/");
  });

  it("makes anything off-site, or that isn't a path, into /", () => {
    expect(safeNext("/settings")).toBe("/settings");
    const tries = [
      "//evil.example",
      "//evil.example/settings",
      "/\\evil.example",
      "\\\\evil.example",
      "https://evil.example/",
      "http://127.0.0.1:3000/settings",
      "javascript:alert(1)",
      "evil.example",
      "settings",
    ];
    for (const next of tries) expect(safeNext(next), next).toBe("/");
  });

  it("makes the connect address itself into /, so it can't loop", () => {
    expect(safeNext("/settings")).toBe("/settings");
    expect(safeNext("/api/spotify/connect")).toBe("/");
    expect(safeNext("/api/spotify/connect?next=/settings")).toBe("/");
  });
});
