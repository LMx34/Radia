"use client";

import { useRouter } from "next/navigation";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { snoozeSpotifyPrompt } from "@/features/spotify/memory";

// /connect-spotify's two choices. Skipping only snoozes Home's prompt for
// this open (nothing is saved on the account), so later opens ask as usual.
export function SignUpStep() {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-2">
      {/* A plain link: it leaves Radia for Spotify's own page. */}
      <a href="/api/spotify/connect?next=/" className={PRIMARY_BUTTON}>
        Connect Spotify
      </a>
      <button
        type="button"
        onClick={() => {
          snoozeSpotifyPrompt();
          router.replace("/");
        }}
        className={SECONDARY_BUTTON}
      >
        Skip for now
      </button>
    </div>
  );
}
