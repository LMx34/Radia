"use client";

import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { NotificationsPill } from "@/features/first-run/feed-pill";
import { saveNotificationsAnswer } from "@/features/first-run/actions";
import { checkPillDevice, setPillAccount, usePillDeclined, usePillDevice } from "@/features/first-run/pill-device";
import { shouldShowNotificationsPill, type NotificationsAnswer } from "@/features/first-run/preferences";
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

// One of the Feed's notifications pills, between the posts. It shows once
// this device is known to have notifications off, unless the account's
// `answer` is "declined". Tapping it opens the first-run setup over the Feed,
// whatever this device or account has done before, and closing it leaves you
// where you were. "Already done" checks the device: if notifications are on,
// every pill on the page goes at once, and if not, the pill says so. Turning
// them on in the setup hides every pill too. Hidden while the reveal's posts are still unveiling: before the Feed
// has said, only the address (`reveal`, /feed?reveal=1) can tell whether the
// reveal will play.
export function FeedNotificationsPill({
  reveal,
  userId,
  answer,
}: {
  reveal: boolean;
  userId: string;
  answer?: NotificationsAnswer;
}) {
  const device = usePillDevice();
  const declined = usePillDeclined(userId);
  useEffect(() => void checkPillDevice(), []);
  useEffect(() => setPillAccount(userId), [userId]);
  const playing = useRevealPlaying();
  const reduced = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const [notOn, setNotOn] = useState(false);

  const wanted = shouldShowNotificationsPill({ notificationsAnswer: declined ? "declined" : answer }, device);
  const hidden = !wanted || (playing === null ? reveal && !reduced : playing === "playing");

  // Saving never gets in the way: if it fails, nothing is said.
  async function alreadyDone() {
    const on = await checkPillDevice();
    setNotOn(!on);
    if (on) void saveNotificationsAnswer("on").catch(() => {});
  }

  return (
    <>
      {!hidden && <NotificationsPill onOpen={() => setOpen(true)} onConfirm={() => void alreadyDone()} notOn={notOn} />}
      {/* Stays open after turning them on, so "You’re all set" still shows. */}
      {open && (
        <Suspense fallback={null}>
          <FirstRunSetup force onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
