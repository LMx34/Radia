"use client";

import { useEffect, useState, useTransition } from "react";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { FirstRunSetup } from "@/features/first-run/setup";
import { dismissSpotifyPrompt, getMySpotifyStatus } from "@/features/spotify/actions";
import { snoozeSpotifyPrompt, spotifySnoozedNow } from "@/features/spotify/memory";
import { SpotifyOutcome } from "@/features/spotify/outcome";
import { shouldShowSpotifyPrompt } from "@/features/spotify/prompt";

// Home's pop-ups, one at a time: the first-run setup comes first, and only
// on an open where it doesn't show may Home ask someone to connect Spotify.

export function HomePrompts() {
  const [setup, setSetup] = useState<"deciding" | "showing" | "not-showing">("deciding");
  return (
    <>
      <SpotifyOutcome quietWhenConnected />
      <FirstRunSetup onDecided={(showing) => setSetup(showing ? "showing" : "not-showing")} />
      {setup === "not-showing" && <SpotifyPrompt />}
    </>
  );
}

// The slide-up sheet asking to connect Spotify. It's never in the way:
// "Not now" (or swiping it away) hides it until Radia is next opened on this
// device, "Don't ask again" stops it on every device, and if anything goes
// wrong while deciding, it quietly stays away.
function SpotifyPrompt() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const snoozed = spotifySnoozedNow();
    if (snoozed) return;
    getMySpotifyStatus()
      .then((status) => {
        if (cancelled) return;
        setOpen(shouldShowSpotifyPrompt({ ...status, snoozed, setupShowing: false }));
      })
      .catch(() => {
        // Stays away.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!open) return null;
  return (
    <BottomSheet
      title="Connect your Spotify"
      onClose={() => {
        snoozeSpotifyPrompt();
        setOpen(false);
      }}
    >
      <PromptChoices />
    </BottomSheet>
  );
}

function PromptChoices() {
  const close = useCloseSheet();
  const [pending, startTransition] = useTransition();
  return (
    <div data-spotify-prompt className="pt-1 pb-2">
      <p className="text-center text-sm text-balance text-text-muted">
        Link your Spotify account to Radia. It’s optional, and you can disconnect any time in Settings.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {/* A plain link: it leaves Radia for Spotify's own page. */}
        <a href="/api/spotify/connect?next=/" className={PRIMARY_BUTTON}>
          Connect Spotify
        </a>
        <button type="button" onClick={close} className={SECONDARY_BUTTON}>
          Not now
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await dismissSpotifyPrompt();
              close();
            })
          }
          className="min-h-11 rounded-full text-sm font-medium text-text-muted transition hover:text-text disabled:opacity-60"
        >
          Don’t ask again
        </button>
      </div>
    </div>
  );
}
