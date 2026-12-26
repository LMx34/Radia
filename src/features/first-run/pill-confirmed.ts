import { useSyncExternalStore } from "react";
import { confirmNotificationsPill } from "@/features/first-run/actions";

// Whether the Feed's notifications pill has been confirmed in this tab, so
// every pill on the page disappears at once, without a reload. The account's
// own record (profiles.preferences, notificationsPill) keeps it gone on every
// device and visit after that. It's kept per account, so someone else logging
// in on the same tab still sees their pills.

let confirmedFor: string | null = null;
// The account whose Feed pills are on the page (set by FeedNotificationsPill),
// for confirmations that come from the setup, which doesn't know who's in.
let feedAccount: string | null = null;
const listeners = new Set<() => void>();

export function setPillAccount(userId: string) {
  feedAccount = userId;
}

// "Already done" on a pill, or notifications turned on (or "I’ve already
// done this") in the setup. Saving never gets in the way: if it fails, the
// pill simply comes back on a later visit.
export function confirmPill(userId: string | null = feedAccount) {
  if (userId && confirmedFor !== userId) {
    confirmedFor = userId;
    listeners.forEach((listener) => listener());
  }
  void confirmNotificationsPill().catch(() => {});
}

export function usePillConfirmed(userId: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => confirmedFor === userId,
    () => false,
  );
}
