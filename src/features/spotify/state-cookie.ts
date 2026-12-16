import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// The cookie that carries a connect attempt from /api/spotify/connect to the
// callback: the random state Spotify must send back, the page to return to
// and when it started. It's httpOnly, lasts 10 minutes and is signed (HMAC
// with a key derived from SPOTIFY_TOKEN_KEY), so a changed cookie is ignored.

export const STATE_COOKIE = "radia_spotify_oauth";
export const STATE_COOKIE_PATH = "/api/spotify";
export const STATE_LIFETIME_SECONDS = 10 * 60;

type Attempt = { state: string; next: string; startedAt: number };

function sign(payload: string, tokenKey: string): string {
  const key = createHmac("sha256", tokenKey).update("radia spotify state cookie").digest();
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function stateCookieValue(attempt: Attempt, tokenKey: string): string {
  const payload = Buffer.from(JSON.stringify({ s: attempt.state, n: attempt.next, t: attempt.startedAt })).toString("base64url");
  return `${payload}.${sign(payload, tokenKey)}`;
}

// The attempt in a cookie, or null if there's none, it was changed, or it's
// more than 10 minutes old.
export function readStateCookie(value: string | undefined, tokenKey: string, now = Date.now()): Attempt | null {
  if (!value) return null;
  const [payload, signature, ...rest] = value.split(".");
  if (!payload || !signature || rest.length) return null;
  const expected = Buffer.from(sign(payload, tokenKey));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { s, n, t } = parsed as Record<string, unknown>;
    if (typeof s !== "string" || typeof n !== "string" || typeof t !== "number") return null;
    const age = now - t;
    if (age < 0 || age > STATE_LIFETIME_SECONDS * 1000) return null;
    return { state: s, next: n, startedAt: t };
  } catch {
    return null;
  }
}
