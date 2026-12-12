import { useSyncExternalStore } from "react";

// The Midweek Mix answers the stories have shown each person since this page
// was opened, kept in the browser for the rest of the visit. The pop-out
// notes each one as it's shown (and tells the database too), and the Feed's
// story bar, which sits behind the pop-out and was loaded before it, reads
// this so its rims are silver as soon as you close the pop-out, without
// reloading. It's kept per person (by user ID), in case someone else logs in
// on the same phone without a reload. Nothing is noted on the server, where
// every visitor would share it.

let seen: ReadonlyMap<string, ReadonlySet<string>> = new Map();
const listeners = new Set<() => void>();
const NONE: ReadonlySet<string> = new Set();

export function noteSeen(viewerId: string, answerId: string) {
  const theirs = seen.get(viewerId) ?? NONE;
  if (theirs.has(answerId)) return;
  seen = new Map(seen).set(viewerId, new Set(theirs).add(answerId));
  listeners.forEach((listener) => listener());
}

// The answers shown to this person so far (none on the server), kept up to
// date.
export function useSeenAnswers(viewerId: string): ReadonlySet<string> {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => seen.get(viewerId) ?? NONE,
    () => NONE,
  );
}
