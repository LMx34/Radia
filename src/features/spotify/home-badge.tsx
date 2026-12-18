import { getMySpotifyStatus } from "@/features/spotify/actions";
import { SpotifyLogo } from "@/features/spotify/logo";

// Under your avatar in Home's header, while your Spotify is connected:
// Spotify's logo and a tick. It hangs below the avatar without taking up
// room, so the header's row (CD, "Radia", avatar) stays on one centre line.
// Nothing with the feature switched off, when not connected, or on any error.
export async function HomeSpotifyBadge() {
  const status = await getMySpotifyStatus();
  if (!status.enabled || !status.connected) return null;
  return (
    <span
      role="img"
      aria-label="Spotify connected"
      data-spotify-badge
      className="absolute top-full left-1/2 mt-1 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-surface py-0.5 pr-1 pl-0.5"
    >
      <SpotifyLogo className="size-4" />
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 text-text">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
