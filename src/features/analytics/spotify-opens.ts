// Counting "Open in Spotify" taps for the admin centre. The database's
// record_spotify_open() adds each one to the person's count for today
// (Brisbane), never storing which song or post.

// Tells the server the pill was tapped (POST /api/spotify-opens), without
// waiting and without ever throwing. keepalive lets the request finish even
// as the browser switches to Spotify.
export function recordSpotifyOpen(): void {
  try {
    void fetch("/api/spotify-opens", { method: "POST", keepalive: true }).catch(() => {});
  } catch {
    // fetch itself failed (very old browser, say): nothing to do.
  }
}
