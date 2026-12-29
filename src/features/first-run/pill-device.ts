import { useSyncExternalStore } from "react";
import { findDeviceState, type DeviceState } from "@/features/notifications/push-device";

// What every notifications pill on the Feed needs to know, shared in this tab
// so they all appear and disappear together, without a reload:
//   - how notifications stand on this device;
//   - who has just said "Don’t ask me again", or turned notifications off in
//     Settings (the account's own record, profiles.preferences, keeps their
//     pills away on later visits). It's kept per account, so someone else
//     logging in here still sees theirs.

let device: DeviceState = "checking";
let declinedFor: string | null = null;
// The account whose pills are on the page (set by FeedNotificationsPill), for
// answers given in the setup, which doesn't know who's in.
let feedAccount: string | null = null;
let checking: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

function changed() {
  listeners.forEach((listener) => listener());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function setPillAccount(userId: string) {
  feedAccount = userId;
}

export function pillDeviceIsOn() {
  device = "on";
  changed();
}

export function pillDeclined() {
  declinedFor = feedAccount;
  changed();
}

// Looks at this device again (several pills asking at once share one look).
// Says whether notifications are on. If it can't tell, they count as not on,
// and what was known before stands.
export function checkPillDevice(): Promise<boolean> {
  checking ??= findDeviceState()
    .then(
      (state) => {
        device = state;
        changed();
        return state === "on";
      },
      () => false,
    )
    .finally(() => {
      checking = null;
    });
  return checking;
}

export function usePillDevice(): DeviceState {
  return useSyncExternalStore(
    subscribe,
    () => device,
    () => "checking",
  );
}

export function usePillDeclined(userId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => declinedFor === userId,
    () => false,
  );
}
