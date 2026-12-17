import "server-only";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import { openToken, sealToken } from "@/features/spotify/crypto";
import { refreshTokens } from "@/features/spotify/spotify-accounts";
import { createAdminClient } from "@/lib/supabase/admin";

// A usable Spotify access token for someone's connection, for features that
// call Spotify as them. Server only: it reads the tokens with the secret key.
//
// - The stored token while it has more than a minute left.
// - Otherwise a refresh: the new access token and expiry are saved, and the
//   refresh token only if Spotify sent a new one (the old one then stops
//   working). Refreshing never moves `authorised_at`: Spotify's refresh
//   tokens expire 6 months after it.
// - invalid_grant (expired or revoked), or tokens that can't be decrypted
//   (SPOTIFY_TOKEN_KEY changed), delete the connection, so the person counts
//   as not connected and can be asked again. Only if it hasn't changed since
//   it was read: when two requests refresh at once, the one that loses gets
//   invalid_grant for the refresh token the other just replaced, and must
//   not delete the connection the other saved.
// - A network error, 429 or 5xx keeps the connection for next time.
// Every failure gives null.

const MARGIN_MS = 60 * 1000;

export async function getSpotifyAccessToken(userId: string): Promise<string | null> {
  const access = await getSpotifyAccess(userId);
  return access.kind === "token" ? access.token : null;
}

// What someone's connection can give a lookup made as them
// (src/features/spotify/lookups.ts), following the rules above:
// - not-connected: the feature is off, or they have no connection;
// - token: a usable access token;
// - failed, expired: Spotify refused the refresh (invalid_grant) or the
//   tokens can't be decrypted, so the connection was removed;
// - failed, error: anything else (reading the row, a refresh's network
//   error, 429 or 5xx, or the connection changing while refreshing).
export type SpotifyAccess =
  | { kind: "not-connected" }
  | { kind: "token"; token: string }
  | { kind: "failed"; reason: "expired" | "error" };

const NOT_CONNECTED: SpotifyAccess = { kind: "not-connected" };
const EXPIRED: SpotifyAccess = { kind: "failed", reason: "expired" };
const FAILED: SpotifyAccess = { kind: "failed", reason: "error" };
const token = (value: string): SpotifyAccess => ({ kind: "token", token: value });

export async function getSpotifyAccess(userId: string): Promise<SpotifyAccess> {
  const settings = spotifyOAuthSettings();
  if (!settings) return NOT_CONNECTED;
  const admin = createAdminClient();
  try {
    const { data: row, error } = await admin
      .from("spotify_connections")
      .select("access_token, refresh_token, access_expires_at, spotify_user_id, authorised_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      console.error("Reading a Spotify connection failed:", error.code);
      return FAILED;
    }
    if (!row) return NOT_CONNECTED;

    // Removes the connection, but only if it still holds the tokens read
    // above. Another request may have refreshed it meanwhile (Spotify then
    // retires the old refresh token, so this request's refresh fails), or the
    // person may have connected again: their newer tokens are kept.
    const forget = async (why: string) => {
      console.warn(`Removing a Spotify connection: ${why}.`);
      const { error: deleteError } = await admin
        .from("spotify_connections")
        .delete()
        .eq("user_id", userId)
        .eq("refresh_token", row.refresh_token)
        .eq("access_token", row.access_token);
      if (deleteError) console.error("Removing a Spotify connection failed:", deleteError.code);
      return EXPIRED;
    };

    const accessToken = openToken(row.access_token, settings.tokenKey);
    const refreshToken = openToken(row.refresh_token, settings.tokenKey);
    if (accessToken === null || refreshToken === null) return forget("its tokens can't be decrypted");

    const expiresAt = Date.parse(row.access_expires_at);
    if (Number.isFinite(expiresAt) && expiresAt - Date.now() > MARGIN_MS) return token(accessToken);

    const refreshed = await refreshTokens(settings, refreshToken);
    if (!refreshed.ok) {
      return refreshed.failure === "invalid_grant" ? forget("Spotify no longer accepts it") : FAILED;
    }
    const { value } = refreshed;
    const update: { access_token: string; access_expires_at: string; updated_at: string; refresh_token?: string } = {
      access_token: sealToken(value.accessToken, settings.tokenKey),
      access_expires_at: value.expiresAt.toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (value.refreshToken) update.refresh_token = sealToken(value.refreshToken, settings.tokenKey);
    // Saved only over the same grant (the same Spotify account, authorised at
    // the same time; refreshing changes neither): if the person connected
    // again meanwhile, perhaps another Spotify account, this older grant's
    // tokens must not replace theirs.
    const { data: saved, error: saveError } = await admin
      .from("spotify_connections")
      .update(update)
      .eq("user_id", userId)
      .eq("spotify_user_id", row.spotify_user_id)
      .eq("authorised_at", row.authorised_at)
      .select("user_id");
    if (saveError) {
      // The new token still works for now. If Spotify rotated the refresh
      // token, the stored one is now spent, and the next refresh will remove
      // the connection.
      console.error("Saving a refreshed Spotify token failed:", saveError.code);
      return token(value.accessToken);
    }
    // The connection changed or went while refreshing: this token belongs to
    // a grant that's no longer the person's connection.
    return saved && saved.length > 0 ? token(value.accessToken) : FAILED;
  } catch (error) {
    console.error("Getting a Spotify access token failed:", error instanceof Error ? error.name : "unknown");
    return FAILED;
  }
}
