"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { disconnectSpotify } from "@/features/spotify/actions";

// Settings' Spotify row: the Spotify account's picture (drawn on the server,
// src/features/spotify/picture.tsx) beside "Connected as <name>", with
// Disconnect (asking first), or "Connect Spotify". Connecting works here even
// after "Don't ask again".
export function SpotifySettings({
  connected,
  spotifyName,
  picture,
}: {
  connected: boolean;
  spotifyName: string | null;
  picture?: ReactNode;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  return (
    <div>
      <h2 className="text-lg font-semibold">Spotify</h2>
      {connected ? (
        <>
          <div className="mt-2 flex items-center gap-3">
            {picture}
            <p className="min-w-0 text-sm text-text-muted">
              {spotifyName ? (
                <>
                  Connected as <span className="font-semibold text-text break-words">{spotifyName}</span>
                </>
              ) : (
                "Connected"
              )}
            </p>
          </div>
          {note && <p role="status" className="mt-2 text-sm text-balance text-text-muted">{note}</p>}
          <button type="button" onClick={() => setConfirming(true)} className={`mt-4 w-full ${SECONDARY_BUTTON}`}>
            Disconnect
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-balance text-text-muted">
            {note ?? "Link your Spotify account to Radia. It’s optional, and you can disconnect any time."}
          </p>
          {/* A plain link: it leaves Radia for Spotify's own page. */}
          <a href="/api/spotify/connect?next=/settings" className={`mt-4 ${SECONDARY_BUTTON}`}>
            Connect Spotify
          </a>
        </>
      )}
      {confirming && (
        <ConfirmSheet
          title="Disconnect Spotify?"
          message="Radia will forget your Spotify account. You can connect it again any time."
          confirmLabel="Disconnect"
          onConfirm={async () => {
            const { disconnected } = await disconnectSpotify();
            setNote(
              disconnected
                ? "Disconnected. You can also remove Radia from your Spotify account at spotify.com/account/apps."
                : "We couldn’t disconnect Spotify. Please try again.",
            );
            if (disconnected) router.refresh();
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
