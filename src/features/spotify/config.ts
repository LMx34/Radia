// Stub for /feature spotify-connect: replaced by the implementation.
export const SPOTIFY_SCOPES: readonly string[] = [];

export type SpotifyOAuthSettings = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenKey: string;
};

// Stub for /feature spotify-connect: replaced by the implementation.
export function spotifyOAuthSettings(
  env: Record<string, string | undefined> = process.env,
): SpotifyOAuthSettings | null {
  void env;
  return null;
}
