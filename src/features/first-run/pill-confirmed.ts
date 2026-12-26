import { useSyncExternalStore } from "react";
import { confirmNotificationsPill } from "@/features/first-run/actions";

// Whether the Feed's notifications pill has been confirmed in this tab, so
// every pill on the page disappears at once, without a reload. The account's
// own record (profiles.preferences, notificationsPill) keeps it gone on every
// device and visit after that.

let confirmed = false;
const listeners = new Set<() => void>();

// "Already done" on a pill, or notifications turned on (or "I’ve already
// done this") in the setup. Saving never gets in the way: if it fails, the
// pill simply comes back on a later visit.
export function confirmPill() {
  if (!confirmed) {
    confirmed = true;
    listeners.forEach((listener) => listener());
  }
  void confirmNotificationsPill().catch(() => {});
}

export function usePillConfirmed(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => confirmed,
    () => false,
  );
}
