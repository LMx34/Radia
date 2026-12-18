"use client";

import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { getMySpotifyStatus, type SpotifyStatus } from "@/features/spotify/actions";

// The signed-in person's Spotify status, asked for once per page load and
// shared by every "Open in Spotify" on the page. Connecting leaves Radia for
// Spotify and comes back with a fresh page, so it never goes stale. Null if
// it couldn't be read (which leaves the links working, as before).
let statusOnce: Promise<SpotifyStatus | null> | null = null;
export function mySpotifyStatusOnce(): Promise<SpotifyStatus | null> {
  statusOnce ??= getMySpotifyStatus().catch(() => null);
  return statusOnce;
}

// Whether "Open in Spotify" must ask to connect first: only with the
// feature switched on and the person not connected. With it off (the live
// site, until Spotify approves the app), or logged out, the links just work.
export function mustConnectToOpen(status: SpotifyStatus | null): boolean {
  return status !== null && status.enabled && !status.connected;
}

// The slide-up sheet "Open in Spotify" shows someone who hasn't connected
// Spotify. Connecting brings them back to the page they were on.
export function ConnectSpotifySheet({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet title="Connect your Spotify" onClose={onClose}>
      <ConnectChoices />
    </BottomSheet>
  );
}

function ConnectChoices() {
  const close = useCloseSheet();
  const here = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;
  return (
    <div data-spotify-connect-sheet className="pt-1 pb-2">
      <p className="text-center text-sm text-balance text-text-muted">
        Connect your Spotify account to open songs in Spotify from Radia. You can disconnect any time in Settings.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {/* A plain link: it leaves Radia for Spotify's own page. */}
        <a href={`/api/spotify/connect?next=${encodeURIComponent(here)}`} className={PRIMARY_BUTTON}>
          Connect Spotify
        </a>
        <button type="button" onClick={close} className={SECONDARY_BUTTON}>
          Not now
        </button>
      </div>
    </div>
  );
}
