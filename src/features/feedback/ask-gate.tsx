"use client";

import { useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { RevealHeld } from "@/features/reveal/held";
import { saveFeedbackAsk } from "./actions";
import { askOnDevice } from "./ask";
import { FeedbackAsk } from "./ask-window";
import { useFeedbackSurvey } from "./shared-survey";

// Asks for feedback over the Feed, once anything before it ("Meet the golden
// record") is closed, and holds the reveal back until it, and the survey if
// they open it, are closed too. `ask` is what to save once it's answered
// (ask.ts), or null not to ask. Either button, Esc and the back gesture all
// count as answering: saved on the account, and on this device in case that
// fails.
export function FeedbackAskGate({
  ask,
  hasSent,
  userId,
  children,
}: {
  ask: string | null;
  hasSent: boolean;
  userId: string;
  children: ReactNode;
}) {
  const heldBefore = useContext(RevealHeld);
  const survey = useFeedbackSurvey();
  const [answered, setAnswered] = useState<string | null>(null);
  // The server can't know what this device remembers, so there it waits.
  const device = useSyncExternalStore(
    () => () => {},
    () => answeredHere(userId),
    () => "checking",
  );
  const due = askOnDevice(ask, answered ?? device, hasSent);
  const waiting = due !== null;

  function answer() {
    if (due === null) return;
    setAnswered(due);
    rememberHere(userId, due);
    void saveFeedbackAsk(due).catch(() => {});
  }

  return (
    <RevealHeld value={heldBefore || waiting || survey.isOpen}>
      {children}
      {waiting && !heldBefore && device !== "checking" && (
        <FeedbackAsk
          onGive={() => {
            answer();
            survey.open();
          }}
          onLater={answer}
        />
      )}
      {survey.sheet}
    </RevealHeld>
  );
}

const keyFor = (userId: string) => `radia:feedback-ask:${userId}`;

function answeredHere(userId: string): string | null {
  try {
    return window.localStorage.getItem(keyFor(userId));
  } catch {
    return null; // private browsing
  }
}

function rememberHere(userId: string, ask: string) {
  try {
    window.localStorage.setItem(keyFor(userId), ask);
  } catch {
    // Not remembered here; the account usually is.
  }
}
