import "server-only";
import type { SpotifyOAuthSettings } from "@/features/spotify/config";

// Spotify's token endpoint and /v1/me, for connecting an account and
// refreshing its access token (Authorization Code flow: Radia's server keeps
// the client secret, sent only in the Basic auth header). Nothing here logs a
// code, a token or the secret: failures are reported by status only.

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const ME_URL = "https://api.spotify.com/v1/me";
const TIMEOUT_MS = 10_000;

export type Tokens = {
  accessToken: string;
  // Spotify may send a new refresh token (which then replaces the old one),
  // or none (keep the old one).
  refreshToken: string | null;
  expiresAt: Date;
  scopes: string[];
};

// Why a call failed: Spotify refused the grant (an expired, revoked or reused
// code or refresh token), refused the account (403), or anything else
// (network, 429, 5xx, a bad answer), which may work later.
export type SpotifyFailure = "invalid_grant" | "forbidden" | "unavailable";

export type Result<T> = { ok: true; value: T } | { ok: false; failure: SpotifyFailure };

const fail = (failure: SpotifyFailure): { ok: false; failure: SpotifyFailure } => ({ ok: false, failure });

function basicAuth(settings: SpotifyOAuthSettings): string {
  return `Basic ${Buffer.from(`${settings.clientId}:${settings.clientSecret}`).toString("base64")}`;
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function askForTokens(settings: SpotifyOAuthSettings, fields: Record<string, string>, what: string): Promise<Result<Tokens>> {
  let response: Response;
  try {
    response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: basicAuth(settings),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    console.warn(`Spotify ${what} failed: no answer.`);
    return fail("unavailable");
  }
  const body = await readJson(response);
  if (!response.ok) {
    const error = typeof body?.error === "string" ? body.error : "unknown";
    console.warn(`Spotify ${what} failed:`, response.status, error);
    return fail(response.status === 400 && error === "invalid_grant" ? "invalid_grant" : "unavailable");
  }
  const accessToken = body?.access_token;
  const expiresIn = body?.expires_in;
  if (typeof accessToken !== "string" || !accessToken || typeof expiresIn !== "number" || !(expiresIn > 0)) {
    console.warn(`Spotify ${what} failed: an unexpected answer.`);
    return fail("unavailable");
  }
  const refreshToken = typeof body?.refresh_token === "string" && body.refresh_token ? body.refresh_token : null;
  const scopes = typeof body?.scope === "string" ? body.scope.split(/\s+/).filter(Boolean) : [];
  return {
    ok: true,
    value: { accessToken, refreshToken, expiresAt: new Date(Date.now() + expiresIn * 1000), scopes },
  };
}

// Swaps the code from the consent page for tokens.
export function exchangeCode(settings: SpotifyOAuthSettings, code: string): Promise<Result<Tokens>> {
  return askForTokens(
    settings,
    { grant_type: "authorization_code", code, redirect_uri: settings.redirectUri },
    "code exchange",
  );
}

// A new access token from the refresh token.
export function refreshTokens(settings: SpotifyOAuthSettings, refreshToken: string): Promise<Result<Tokens>> {
  return askForTokens(settings, { grant_type: "refresh_token", refresh_token: refreshToken }, "token refresh");
}

export type SpotifyProfile = { id: string; displayName: string | null };

// Who the access token belongs to. 403 means the Spotify account isn't one
// the app may serve (the Personal tier's 5 named users).
export async function getProfile(accessToken: string): Promise<Result<SpotifyProfile>> {
  let response: Response;
  try {
    response = await fetch(ME_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    console.warn("Reading the Spotify profile failed: no answer.");
    return fail("unavailable");
  }
  if (!response.ok) {
    console.warn("Reading the Spotify profile failed:", response.status);
    return fail(response.status === 403 ? "forbidden" : "unavailable");
  }
  const body = await readJson(response);
  const id = body?.id;
  if (typeof id !== "string" || !id || id.length > 255) {
    console.warn("Reading the Spotify profile failed: an unexpected answer.");
    return fail("unavailable");
  }
  const name = typeof body?.display_name === "string" && body.display_name.trim() ? body.display_name.trim().slice(0, 255) : null;
  return { ok: true, value: { id, displayName: name } };
}

// The profile picture of the Spotify account the access token belongs to,
// for Settings: the smallest one at least 64px across (Spotify sends one or
// two sizes), or null if there's none or anything goes wrong. Only an https
// address is accepted, as it goes straight into an <img>.
export async function getProfilePicture(accessToken: string): Promise<string | null> {
  try {
    const response = await fetch(ME_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      console.warn("Reading the Spotify profile picture failed:", response.status);
      return null;
    }
    const body = await readJson(response);
    const images: { url?: unknown; width?: unknown }[] = Array.isArray(body?.images) ? body.images : [];
    const usable = images
      .filter((image) => typeof image?.url === "string" && image.url.startsWith("https://"))
      .map((image) => ({ url: image.url as string, width: typeof image.width === "number" ? image.width : 0 }))
      .sort((a, b) => a.width - b.width);
    const chosen = usable.find((image) => image.width >= 64) ?? usable.at(-1);
    return chosen?.url ?? null;
  } catch {
    console.warn("Reading the Spotify profile picture failed: no answer.");
    return null;
  }
}
