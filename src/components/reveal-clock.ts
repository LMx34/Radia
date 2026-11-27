"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// Timing shared by the stereo's moving parts, the countdown and the reveal.

const SECOND = 1000;

// How long "THE PICKS ARE IN!" stays up after a reveal.
export const CELEBRATION_MS = 10 * SECOND;

// The time now, ticking once a second (lined up with the clock's seconds).
// `initial` is the server's clock when the page was made, so the first frame
// matches the page the server sent.
export function useNow(initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      timer = setTimeout(tick, SECOND - (time % SECOND));
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, []);
  return now;
}

// Whether the reveal is happening right now: from the moment the countdown
// reaches zero until CELEBRATION_MS afterwards. `previous` is the latest
// reveal the server knows of, which, once the page has refreshed at zero, is
// the one that has just happened.
export function isCelebrating(now: number, next: number, previous: number): boolean {
  return now >= next || (now >= previous && now - previous < CELEBRATION_MS);
}

// The reveal being celebrated (the same before and after the page refreshes).
export function celebratedReveal(now: number, next: number, previous: number): number {
  return now >= next ? next : previous;
}

// Whether the device asks for reduced motion (false until known).
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

// Which reveal this device has already watched on the Feed. It's kept in this
// browser only (nothing is stored online), so the "picks are in" card shows
// again on a new phone. Storage can be unavailable (private browsing), so
// every use is guarded.
const SEEN_KEY = "radia:seen-reveal";
const seenListeners = new Set<() => void>();

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markRevealSeen(revealAt: number) {
  try {
    window.localStorage.setItem(SEEN_KEY, String(revealAt));
  } catch {
    // Not remembered; the card simply shows again next time.
  }
  seenListeners.forEach((listener) => listener());
}

// The reveal last watched here: undefined while unknown (on the server and
// while the page loads), null if none.
export function useSeenReveal(): string | null | undefined {
  return useSyncExternalStore(
    (onChange) => {
      seenListeners.add(onChange);
      window.addEventListener("storage", onChange);
      return () => {
        seenListeners.delete(onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    readSeen,
    () => undefined,
  );
}
