// What the song search shows (the weekly pick and the Midweek Mix share it),
// now that songs are only ever looked up with the person's own Spotify
// connection:
// - "search": the search box, when they're connected, or when their status
//   couldn't be read (null), leaving it to the server (/api/search answers
//   403 with needsSpotify if they aren't);
// - "connect": a line asking them to connect Spotify and a "Connect Spotify"
//   button, when the feature is on and they aren't connected;
// - "unavailable": "Song search isn't available right now.", when the
//   feature is switched off, as nobody can connect.
//
// This file has no imports.

export type SongSearchAccess = "search" | "connect" | "unavailable";

export function songSearchAccess(status: { enabled: boolean; connected: boolean } | null): SongSearchAccess {
  if (status === null) return "search";
  if (!status.enabled) return "unavailable";
  return status.connected ? "search" : "connect";
}
