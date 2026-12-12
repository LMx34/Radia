import { useSyncExternalStore } from "react";

// Whether the Feed's reveal is playing, for what steps aside while it does
// (the Midweek Mix story bar at the top of the Feed):
// - "playing": posts are still unveiling;
// - "finished": they all have, but the page is scrolled down, so it waits
//   until you're back at the top (appearing above you then would push the
//   posts down while you're reading them);
// - "over": no reveal is playing.
// The Feed says which: RevealSequence while it's on the page, or
// NothingToReveal when there are no posts (or they couldn't load). Once you've been back at the top
// after a reveal finished, it stays "over" for that reveal (coming back to
// the Feed included), until "Replay the reveal" plays it again.
//
// null means nothing on the page has said yet: on the server, as a page
// first loads, and between pages (each one says afresh, so what the last
// one said is never mistaken for this one's). Then only the address can
// tell whether a reveal will play.
export type RevealPlaying = "playing" | "finished" | "over";

let state: RevealPlaying | null = null;
// The reveal whose finish you've been back at the top for, if any.
let overFor: number | null = null;
let stopWaiting: (() => void) | null = null;
const listeners = new Set<() => void>();

function publish(next: RevealPlaying | null) {
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

// From RevealSequence: the reveal at `revealAt` is in this state, or (null)
// it has left the page.
export function setRevealPlaying(revealAt: number, next: RevealPlaying | null) {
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
  publish(next);
}

// From the Feed with no posts, or none that loaded (NothingToReveal): there's no reveal to play
// (`true`), or that Feed has left the page (`false`).
export function setNothingToReveal(here: boolean) {
  stopWaiting?.();
  stopWaiting = null;
  publish(here ? "over" : null);
}

// The state now.
export function readRevealPlaying(): RevealPlaying | null {
  return state;
}

// The same, kept up to date (null on the server).
export function useRevealPlaying(): RevealPlaying | null {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    readRevealPlaying,
    () => null,
  );
}
