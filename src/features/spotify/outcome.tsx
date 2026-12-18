"use client";

import { useEffect, useState } from "react";
import { snoozeSpotifyPrompt } from "@/features/spotify/memory";

// What happened when someone came back from Spotify: /api/spotify/callback
// sends them back with spotify=<result>. This shows a one-line note for it
// (nothing for "denied": they pressed Cancel themselves), then takes the
// result out of the address so a refresh doesn't show it again.

const MESSAGES: Record<string, string> = {
  connected: "Spotify connected.",
  taken: "That Spotify account is already connected to another Radia account.",
  "not-allowed": "Spotify hasn’t let Radia connect this account yet.",
  error: "We couldn’t connect Spotify. Please try again.",
};

// The result in the address, read once on the device (or null).
function readSpotifyOutcome(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("spotify");
  } catch {
    return null;
  }
}

// `quietWhenConnected`: Home shows a badge under your avatar instead of
// "Spotify connected." (src/features/spotify/home-badge.tsx).
export function SpotifyOutcome({ quietWhenConnected = false }: { quietWhenConnected?: boolean } = {}) {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const outcome = readSpotifyOutcome();
    if (!outcome) return;
    snoozeSpotifyPrompt();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address after hydration
    setMessage(quietWhenConnected && outcome === "connected" ? null : (MESSAGES[outcome] ?? null));
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("spotify");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // The note still shows.
    }
  }, [quietWhenConnected]);

  if (!message) return null;
  return (
    <p role="status" className="rounded-[18px] border border-line bg-surface px-4 py-3 text-sm text-balance text-text">
      {message}
    </p>
  );
}
