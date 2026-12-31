"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { sendFeedback } from "./actions";
import { NO_ANSWERS } from "./rules";
import { Survey } from "./survey";

const LOOKS = {
  // Home and the Feed: a small, quiet pill with a thin dusky red outline, used
  // for nothing else. In the middle of Home, and smaller beside the Feed's title.
  prompt:
    "flex min-h-11 w-fit items-center justify-center self-center rounded-full border border-feedback-line px-5 text-center text-sm font-medium text-text-muted transition hover:bg-surface-raised hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac",
  settings: `${SECONDARY_BUTTON} w-full`,
};

// "Leave feedback", and the survey it opens in a slide-up sheet. The answers
// are kept here rather than in the sheet, so closing it by accident loses
// nothing. Once they're sent, the page is fetched again when the sheet closes
// (never before, as that takes this button and its open sheet away), so the
// button goes from Home and the Feed.
export function FeedbackButton({ look }: { look: "prompt" | "settings" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const [status, setStatus] = useState<"answering" | "sending" | "sent">("answering");
  const [error, setError] = useState<string>();
  const isOpen = useRef(false); // `open` as it is now, for a send that's still going
  const refreshDue = useRef(false); // sent, but the page hasn't been fetched again yet

  // Leaving the page with the sheet open (the phone's back gesture, say)
  // closes it. If the survey has been sent, the page is fetched again now, or
  // the one you land on would keep its button; if it's still sending, send()
  // does that when it finishes. Next.js keeps a page you leave, hidden, so
  // this runs then too.
  useEffect(
    () => () => {
      isOpen.current = false;
      setOpen(false);
      if (!refreshDue.current) return;
      refreshDue.current = false;
      setStatus("answering");
      router.refresh();
    },
    [router],
  );

  function show(next: boolean) {
    isOpen.current = next;
    setOpen(next);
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

  return (
    <>
      <button type="button" onClick={() => show(true)} className={LOOKS[look]}>
        Leave feedback
      </button>
      {open && (
        <BottomSheet title="Leave feedback" onClose={onClose}>
          {status === "sent" ? (
            <ThankYou />
          ) : (
            <Survey answers={answers} onChange={setAnswers} onSend={send} sending={status === "sending"} error={error} />
          )}
        </BottomSheet>
      )}
    </>
  );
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
