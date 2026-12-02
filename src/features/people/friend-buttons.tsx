"use client";

import { useActionState, useState, type ReactNode } from "react";
import { changeFriendRequest, type FriendButtonState } from "@/features/people/actions";
import { ConfirmSheet } from "@/components/confirm-sheet";
import type { Relation } from "@/features/people/friend-requests";

// The friend-request buttons next to a person, depending on how you're
// linked: "Add friend"; "Requested" (tap it to take the request back);
// "Accept" and "Decline"; or just "Friends". Used in search results, in
// friend requests and on profiles. Each button tells screen readers whose it
// is, as there can be a list of them.
export function FriendButtons({
  personId,
  name,
  relation,
  size = "small",
  align = "end",
}: {
  personId: string;
  name: string;
  relation: Relation;
  size?: "small" | "large";
  align?: "start" | "end";
}) {
  const [state, dispatch, pending] = useActionState<FriendButtonState, FormData>(changeFriendRequest, {
    relation,
  });
  const sizing = size === "large" ? "px-5 py-2.5" : "px-3 py-1.5";
  const [asking, setAsking] = useState(false);

  function step(which: string, label: ReactNode, style: keyof typeof STYLES, question?: string) {
    const className = `inline-flex items-center gap-1 rounded-full text-sm font-semibold whitespace-nowrap transition disabled:opacity-60 ${sizing} ${STYLES[style]}`;
    // Taking a request back asks first, in Radia's own sheet.
    if (question) {
      return (
        <>
          <button type="button" disabled={pending} onClick={() => setAsking(true)} className={className}>
            {label}
          </button>
          {asking && (
            <ConfirmSheet
              title={question}
              confirmLabel="Cancel request"
              dismissLabel="Keep it"
              onConfirm={() => {
                const form = new FormData();
                form.set("personId", personId);
                form.set("step", which);
                dispatch(form);
              }}
              onClose={() => setAsking(false)}
            />
          )}
        </>
      );
    }
    return (
      <form action={dispatch}>
        <input type="hidden" name="personId" value={personId} />
        <input type="hidden" name="step" value={which} />
        <button type="submit" disabled={pending} className={className}>
          {label}
        </button>
      </form>
    );
  }

  let buttons: ReactNode;
  if (state.relation === "friend") {
    buttons = (
      <span className={`inline-flex items-center gap-1 text-sm font-semibold text-lilac ${sizing}`}>
        <TickIcon />
        Friends
      </span>
    );
  } else if (state.relation === "sent") {
    buttons = step(
      "cancel",
      <>
        <TickIcon />
        Requested
        <span className="sr-only">: cancel your friend request to {name}</span>
      </>,
      "outline",
      `Cancel your friend request to ${name}?`,
    );
  } else if (state.relation === "received") {
    buttons = (
      <>
        {step(
          "accept",
          <>
            Accept<span className="sr-only"> {name}’s friend request</span>
          </>,
          "primary",
        )}
        {step(
          "decline",
          <>
            Decline<span className="sr-only"> {name}’s friend request</span>
          </>,
          "quiet",
        )}
      </>
    );
  } else {
    buttons = step(
      "ask",
      <>
        <PlusIcon />
        Add friend<span className="sr-only">: {name}</span>
      </>,
      "primary",
    );
  }

  return (
    <div className={`flex shrink-0 flex-col gap-1 ${align === "start" ? "items-start" : "items-end"}`}>
      <div className="flex items-center gap-1.5">{buttons}</div>
      {state.error && (
        <p aria-live="polite" className={`text-xs font-medium text-rose-300 ${align === "start" ? "" : "text-right"}`}>
          {state.error}
        </p>
      )}
    </div>
  );
}

const STYLES = {
  primary: "bg-lilac text-night hover:bg-lilac-soft",
  outline: "border border-lilac/40 text-lilac hover:bg-lilac/10",
  quiet: "text-mist hover:bg-lilac/10 hover:text-lilac-soft",
};

const iconProps = {
  viewBox: "0 0 24 24",
  className: "size-4",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function PlusIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 6v12M6 12h12" />
    </svg>
  );
}

function TickIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
