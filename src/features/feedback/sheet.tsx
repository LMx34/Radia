"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { sendFeedback } from "./actions";
import { NO_ANSWERS } from "./rules";
import { Survey } from "./survey";

export type FeedbackSheet = { open: () => void; isOpen: boolean; sheet: ReactNode };

// The feedback survey in a slide-up sheet, for whatever opens it: the "Leave
// feedback" button, and the Feed's ask. Show `sheet` somewhere. The answers
// are kept here rather than in the sheet, so closing it by accident loses
// nothing. Once they're sent, the page is fetched again when the sheet closes
// (never before, as that takes this button and its open sheet away), so the
// button goes from Home and the Feed.
export function useFeedbackSheet(): FeedbackSheet {
  const router = useRouter();
  const [isShown, setIsShown] = useState(false);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const [status, setStatus] = useState<"answering" | "sending" | "sent">("answering");
  const [error, setError] = useState<string>();
  const isOpen = useRef(false); // `isShown` as it is now, for a send that's still going
  const refreshDue = useRef(false); // sent, but the page hasn't been fetched again yet

  // Leaving the page with the sheet open (the phone's back gesture, say)
  // closes it. If the survey has been sent, the page is fetched again now, or
  // the one you land on would keep its button; if it's still sending, send()
  // does that when it finishes. Next.js keeps a page you leave, hidden, so
  // this runs then too.
  useEffect(
    () => () => {
      isOpen.current = false;
      setIsShown(false);
      if (!refreshDue.current) return;
      refreshDue.current = false;
      setStatus("answering");
      router.refresh();
    },
    [router],
  );

  function show(next: boolean) {
    isOpen.current = next;
    setIsShown(next);
  }

  function startAfresh() {
    refreshDue.current = false;
    setStatus("answering");
    router.refresh();
  }

  async function send() {
    setStatus("sending");
    setError(undefined);
    // A rejection means it never reached the server (no connection, say).
    const result = await sendFeedback(answers).catch(() => ({
      error: "We couldn’t send your feedback. Check your connection and try again.",
    }));
    if (result?.error) {
      setError(result.error);
      setStatus("answering");
      return;
    }
    setAnswers(NO_ANSWERS);
    if (isOpen.current) {
      refreshDue.current = true;
      setStatus("sent");
    } else {
      startAfresh(); // closed while it was sending, so there's no thank-you to wait for
    }
  }

  function onClose() {
    show(false);
    if (status === "sent") startAfresh();
  }

  const sheet = isShown && (
    <BottomSheet title="Leave feedback" onClose={onClose}>
      {status === "sent" ? (
        <ThankYou />
      ) : (
        <Survey answers={answers} onChange={setAnswers} onSend={send} sending={status === "sending"} error={error} />
      )}
    </BottomSheet>
  );
  return { open: () => show(true), isOpen: isShown, sheet };
}

function ThankYou() {
  const close = useCloseSheet();
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-6 text-center">
      <p className="text-[17px] font-semibold">Thank you!</p>
      <p className="text-sm text-balance text-text-muted">Your feedback is on its way to the people who run Radia.</p>
      <button type="button" onClick={close} className={`mt-4 w-full ${PRIMARY_BUTTON}`}>
        Done
      </button>
    </div>
  );
}
