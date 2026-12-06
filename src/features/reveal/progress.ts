// How far through a reveal's unveiling you've got on this device: how many
// posts are already unveiled. Coming back to the Feed (or opening the reveal
// again from its notification) carries on from there, so posts already
// unveiled stay unveiled and nothing replays. Only "Replay the reveal" starts
// it again. Kept in localStorage for the latest reveal only.

import { useSyncExternalStore } from "react";

export const REVEAL_PROGRESS_KEY = "radia:reveal-progress";
const listeners = new Set<() => void>();

// Posts already unveiled for the reveal at `revealAt` (0 if none, or if the
// note is for another reveal).
export function readRevealProgress(revealAt: number): number {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(REVEAL_PROGRESS_KEY) ?? "null");
    if (
      value &&
      typeof value === "object" &&
      "revealAt" in value &&
      "shown" in value &&
      value.revealAt === revealAt &&
      typeof value.shown === "number" &&
      Number.isInteger(value.shown) &&
      value.shown > 0
    ) {
      return value.shown;
    }
  } catch {
    // Unreadable or unavailable (private browsing).
  }
  return 0;
}

export function saveRevealProgress(revealAt: number, shown: number) {
  try {
    window.localStorage.setItem(REVEAL_PROGRESS_KEY, JSON.stringify({ revealAt, shown: Math.max(0, Math.floor(shown)) }));
  } catch {
    // Not remembered; at worst the posts unveil again.
  }
  listeners.forEach((listener) => listener());
}

// The same, kept up to date for a component (0 on the server, and when
// `enabled` is false).
export function useRevealProgress(revealAt: number, enabled: boolean): number {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      window.addEventListener("storage", onChange);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => (enabled ? readRevealProgress(revealAt) : 0),
    () => 0,
  );
}
