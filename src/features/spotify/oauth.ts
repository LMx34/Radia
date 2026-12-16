import { timingSafeEqual } from "node:crypto";
import { SPOTIFY_SCOPES, type SpotifyOAuthSettings } from "@/features/spotify/config";

// The parts of Spotify's Authorization Code flow that need no network: the
// consent page's address, reading what Spotify sends back, and keeping the
// page to return to on Radia.

const AUTHORISE_URL = "https://accounts.spotify.com/authorize";
const CONNECT_PATH = "/api/spotify/connect";

// Spotify's consent page, coming back to the redirect address with `state`.
// The client secret never goes in it.
export function authoriseUrl(settings: SpotifyOAuthSettings, state: string): string {
  const query = new URLSearchParams({
    client_id: settings.clientId,
    response_type: "code",
    redirect_uri: settings.redirectUri,
    state,
    scope: SPOTIFY_SCOPES.join(" "),
  });
  return `${AUTHORISE_URL}?${query}`;
}

export type CallbackResult = { kind: "code"; code: string } | { kind: "denied" } | { kind: "invalid" };

function sameState(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// What Spotify sent back to the callback. Nothing counts unless its state
// matches the one this browser was given: a code, or "denied" when they
// pressed Cancel (access_denied). Anything else is invalid.
export function readCallback(
  params: URLSearchParams,
  expectedState: string | null | undefined,
): CallbackResult {
  const state = params.get("state");
  if (!expectedState || !state || !sameState(state, expectedState)) return { kind: "invalid" };
  const error = params.get("error");
  if (error) return error === "access_denied" ? { kind: "denied" } : { kind: "invalid" };
  const code = params.get("code");
  return code ? { kind: "code", code } : { kind: "invalid" };
}

// A page on Radia to go back to: a path starting with one "/" (never "//" or
// "/\", which browsers treat as another site), and never the connect address
// itself (which would loop). Anything else is Home.
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(next)) return "/";
  try {
    const url = new URL(next, "http://radia.invalid");
    if (url.origin !== "http://radia.invalid") return "/";
    if (url.pathname === CONNECT_PATH || url.pathname.startsWith(`${CONNECT_PATH}/`)) return "/";
  } catch {
    return "/";
  }
  return next;
}
