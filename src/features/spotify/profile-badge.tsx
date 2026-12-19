import { getMySpotifyStatus } from "@/features/spotify/actions";
import { SpotifyLogo } from "@/features/spotify/logo";

// A "Spotify connected" pill with Spotify's logo, on your own profile only,
// between your name and "Joined …". It reads the caller's own status
// (my_spotify_status), so it can only ever say whether *you* are connected:
// the profile page renders it only when the profile is yours, and nobody
// else's connection is readable anyway. Nothing with the feature switched
// off, when not connected, or on any error.
export async function ProfileSpotifyBadge() {
  const status = await getMySpotifyStatus();
  if (!status.enabled || !status.connected) return null;
  return (
    <span
      data-spotify-badge
      className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-xs font-medium text-text"
    >
      <SpotifyLogo className="size-5" />
      Spotify connected
    </span>
  );
}
