import { useSyncExternalStore } from "react";

// The Midweek Mix answers the stories have shown you since this page was
// opened, kept in the browser for the rest of the visit. The pop-out notes
// each one as it's shown (and tells the database too), and the Feed's story
// bar, which sits behind the pop-out and was loaded before it, reads this so
// its rims are silver as soon as you close the pop-out, without reloading.
// Nothing is noted on the server, where every visitor would share it.

let seen: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const NONE: ReadonlySet<string> = new Set();

export function noteSeen(answerId: string) {
  if (seen.has(answerId)) return;
  seen = new Set(seen).add(answerId);
  listeners.forEach((listener) => listener());
}

// The answers shown so far (none on the server), kept up to date.
export function useSeenAnswers(): ReadonlySet<string> {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => seen,
    () => NONE,
  );
}
