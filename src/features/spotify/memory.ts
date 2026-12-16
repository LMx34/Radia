import { SPOTIFY_SNOOZE_KEY } from "@/features/spotify/prompt";

// Home's Spotify prompt, "Not now" on this device: hidden until Radia is next
// opened (the browser's session ends), or at most 12 hours for tabs that stay
// open for days, like the first-run setup's "Not now". Browsers can refuse
// storage (private windows), so both are wrapped: at worst it asks again.

const SNOOZE_MS = 12 * 60 * 60 * 1000;

export function spotifySnoozedNow(now = Date.now()): boolean {
  try {
    const at = Number(sessionStorage.getItem(SPOTIFY_SNOOZE_KEY));
    return at > 0 && now - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

export function snoozeSpotifyPrompt() {
  try {
    sessionStorage.setItem(SPOTIFY_SNOOZE_KEY, String(Date.now()));
  } catch {
    // Not kept; closing still works for now.
  }
}
