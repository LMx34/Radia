// Whether Home asks someone to connect Spotify (the slide-up sheet). No
// imports: test scripts load this file directly.

// "Not now" on this device, until Radia is next opened (at most 12 hours),
// like the first-run setup's "Not now".
export const SPOTIFY_SNOOZE_KEY = "radia:spotify:snoozed";

// Asks only with the feature on, someone not connected who hasn't chosen
// "Don't ask again", hasn't snoozed it on this device, and isn't being shown
// the first-run setup (which comes first).
export function shouldShowSpotifyPrompt(input: {
  enabled: boolean;
  connected: boolean;
  dismissed: boolean;
  snoozed: boolean;
  setupShowing: boolean;
}): boolean {
  return input.enabled && !input.connected && !input.dismissed && !input.snoozed && !input.setupShowing;
}
