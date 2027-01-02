"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { RevealHeld } from "@/features/reveal/held";
import { saveGoldenIntroSeen } from "./actions";
import { GoldenRecordIntro } from "./intro";

// Shows "Meet the golden record" over the Feed if the account hasn't seen it
// (`show`), and holds the reveal back until it's closed. Closing it counts as
// seen: saved on the account, and on this device in case that fails. `next` is
// its button, if something else comes after it.
export function GoldenIntroGate({
  show,
  firstWeek,
  next,
  userId,
  children,
}: {
  show: boolean;
  firstWeek: boolean;
  next?: string;
  userId: string;
  children: ReactNode;
}) {
  const [closed, setClosed] = useState(false);
  // The server can't know what this device remembers, so there it waits:
  // nothing shows, and nothing unveils, until the browser has looked.
  const device = useSyncExternalStore(
    () => () => {},
    () => (seenHere(userId) ? "seen" : "new"),
    () => "checking",
  );
  const waiting = show && !closed && device !== "seen";

  function close() {
    setClosed(true);
    rememberHere(userId);
    void saveGoldenIntroSeen().catch(() => {});
  }

  return (
    <RevealHeld value={waiting}>
      {children}
      {waiting && device === "new" && <GoldenRecordIntro firstWeek={firstWeek} next={next} onClose={close} />}
    </RevealHeld>
  );
}

const keyFor = (userId: string) => `radia:golden-record-intro:${userId}`;

function seenHere(userId: string): boolean {
  try {
    return window.localStorage.getItem(keyFor(userId)) === "seen";
  } catch {
    return false; // private browsing
  }
}

function rememberHere(userId: string) {
  try {
    window.localStorage.setItem(keyFor(userId), "seen");
  } catch {
    // Not remembered here; the account usually is.
  }
}
