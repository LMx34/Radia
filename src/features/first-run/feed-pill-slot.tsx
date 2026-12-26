"use client";

import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { NotificationsPill } from "@/features/first-run/feed-pill";
import { confirmPill, setPillAccount, usePillConfirmed } from "@/features/first-run/pill-confirmed";
import { useRevealPlaying } from "@/features/reveal/playing";
import { usePrefersReducedMotion } from "@/features/reveal/clock";

// The setup's screens load only once a pill is tapped. If they can't load
// (offline, say), the tap simply does nothing.
type SetupProps = { force?: boolean; onClose?: () => void };

const FirstRunSetup = lazy(async (): Promise<{ default: ComponentType<SetupProps> }> => {
  try {
    return { default: (await import("@/features/first-run/setup")).FirstRunSetup };
  } catch {
    return { default: CouldNotLoad };
  }
});

function CouldNotLoad({ onClose }: SetupProps) {
  useEffect(() => onClose?.(), [onClose]);
  return null;
}

// One of the Feed's notifications pills, between the posts (the Feed only
// places them for an account that hasn't confirmed yet). Tapping it opens
// the first-run setup over the Feed, whatever this device or account has
// done before, and closing it leaves you where you were. "Already done", or
// turning notifications on in the setup, hides every pill on the page at
// once. Hidden while the reveal's posts are still unveiling: before the Feed
// has said, only the address (`reveal`, /feed?reveal=1) can tell whether the
// reveal will play.
export function FeedNotificationsPill({ reveal, userId }: { reveal: boolean; userId: string }) {
  const confirmed = usePillConfirmed(userId);
  useEffect(() => setPillAccount(userId), [userId]);
  const playing = useRevealPlaying();
  const reduced = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);

  const hidden = confirmed || (playing === null ? reveal && !reduced : playing === "playing");

  return (
    <>
      {!hidden && <NotificationsPill onOpen={() => setOpen(true)} onConfirm={() => confirmPill(userId)} />}
      {/* Stays open after confirming, so "You’re all set" still shows. */}
      {open && (
        <Suspense fallback={null}>
          <FirstRunSetup force onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
