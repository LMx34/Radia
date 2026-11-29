"use client";

import { useTransition } from "react";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";

// Radia's own "Are you sure?", instead of the browser's plain pop-up: a
// small sheet that slides up with the question, a button to go ahead and
// one to back out. Show it by rendering it; `onClose` runs once it has slid
// away (after going ahead, or backing out).
export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  dismissLabel = "Cancel",
  onConfirm,
  onClose,
}: {
  title: string; // the question, e.g. "Leave Uni Crew?"
  message?: string; // what it means, if that needs saying
  confirmLabel: string; // e.g. "Leave group"
  dismissLabel?: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <BottomSheet title={title} onClose={onClose}>
      <Choices message={message} confirmLabel={confirmLabel} dismissLabel={dismissLabel} onConfirm={onConfirm} />
    </BottomSheet>
  );
}

function Choices({
  message,
  confirmLabel,
  dismissLabel,
  onConfirm,
}: {
  message?: string;
  confirmLabel: string;
  dismissLabel: string;
  onConfirm: () => void | Promise<void>;
}) {
  const close = useCloseSheet();
  const [pending, startTransition] = useTransition();
  return (
    <div data-confirm-sheet className="pt-1 pb-2">
      {message && <p className="text-center text-sm text-balance text-mist">{message}</p>}
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          data-confirm
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await onConfirm();
              close();
            })
          }
          className="rounded-full bg-rose-300 py-3 font-semibold text-night transition hover:bg-rose-200 active:scale-[0.98] disabled:opacity-60"
        >
          {pending ? "One moment…" : confirmLabel}
        </button>
        <button
          type="button"
          data-dismiss
          onClick={close}
          className="rounded-full py-3 font-semibold text-lilac transition hover:bg-lilac/10"
        >
          {dismissLabel}
        </button>
      </div>
    </div>
  );
}
