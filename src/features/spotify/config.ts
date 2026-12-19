// Connecting a Radia account to the person's own Spotify account (Spotify's
// Authorization Code flow). This holds its settings: the permissions Radia
// asks for, and the switch.
//
// The feature is on only when SPOTIFY_OAUTH_ENABLED is "true" and the four
// other settings are all there. Radia's Spotify app is on Spotify's Personal
// tier (formerly Development Mode), which lets only 5 named Spotify users
// connect, so the switch stays off on the live site until Spotify approves
// the app. With it off, nothing about connecting shows anywhere.
//
// The music service (src/lib/music/) searches Spotify's catalogue only with
// a connected person's own token (src/features/spotify/lookups.ts): Radia
// has no Spotify keys of its own for that, so with the switch off nobody can
// search or pick.

// What Radia asks permission for, in this order. Asked for up front so later
// features don't need people to connect again. `/v1/me` (the Spotify ID and
// name) needs no permission.
export const SPOTIFY_SCOPES: readonly string[] = [
  "user-read-recently-played",
  "user-top-read",
  "user-read-currently-playing",
  "user-library-read",
  "playlist-modify-private",
  "playlist-modify-public",
  // Added December 2026 for the song search's playlists. Connections made
  // before then don't have it, and are asked to reconnect there.
  "playlist-read-private",
  // Added December 2026 for "Turn into a playlist"'s playlist cover. Connections
  // made before then don't have it, and are asked to reconnect only where the
  // cover would be.
  "ugc-image-upload",
];

export type SpotifyOAuthSettings = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  // AES-256-GCM key for the stored tokens: 32 bytes, base64.
  tokenKey: string;
};

// The settings, or null when the feature is off.
export function spotifyOAuthSettings(
  env: Record<string, string | undefined> = process.env,
): SpotifyOAuthSettings | null {
  if (env.SPOTIFY_OAUTH_ENABLED !== "true") return null;
  const clientId = env.SPOTIFY_OAUTH_CLIENT_ID;
  const clientSecret = env.SPOTIFY_OAUTH_CLIENT_SECRET;
  const redirectUri = env.SPOTIFY_OAUTH_REDIRECT_URI;
  const tokenKey = env.SPOTIFY_TOKEN_KEY;
  if (!clientId || !clientSecret || !redirectUri || !tokenKey) return null;
  return { clientId, clientSecret, redirectUri, tokenKey };
}
