import { useSyncExternalStore } from "react";

// Whether the Feed's reveal is playing, for what steps aside while it does
// (the Midweek Mix story bar at the top of the Feed):
// - "playing": posts are still unveiling;
// - "finished": they all have, but the page is scrolled down, so it waits
//   until you're back at the top (appearing above you then would push the
//   posts down while you're reading them);
// - "over": no reveal is playing, or there's none on the page.
// RevealSequence says which; once you've been back at the top after a
// reveal finished, it stays "over" for that reveal (coming back to the Feed
// included), until "Replay the reveal" plays it again.
export type RevealPlaying = "playing" | "finished" | "over";

let state: RevealPlaying = "over";
// The reveal whose finish you've been back at the top for, if any.
let overFor: number | null = null;
let stopWaiting: (() => void) | null = null;
const listeners = new Set<() => void>();

export function setRevealPlaying(revealAt: number, next: RevealPlaying) {
  stopWaiting?.();
  stopWaiting = null;
  if (next === "playing") overFor = null;
  if (next === "finished") {
    if (overFor === revealAt || window.scrollY < 1) {
      overFor = revealAt;
      next = "over";
    } else {
      const onScroll = () => {
        if (window.scrollY < 1) setRevealPlaying(revealAt, "finished");
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      stopWaiting = () => window.removeEventListener("scroll", onScroll);
    }
  }
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

// The state now.
export function readRevealPlaying(): RevealPlaying {
  return state;
}

// The same, kept up to date; "unknown" on the server and while the page
// first loads, when only the address can say whether a reveal will play.
export function useRevealPlaying(): RevealPlaying | "unknown" {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    readRevealPlaying,
    () => "unknown",
  );
}
