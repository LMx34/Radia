"use client";

import { useActionState } from "react";
import type { FriendButtonState } from "@/features/people/actions";
import { sendFriendRequest } from "@/features/people/send-friend-request";
import type { Person } from "./types";

// How someone who isn't your friend is marked in likes, golden records and
// comments. Two looks, while one is being chosen (see names-look.tsx):
// - Ben's: "+ Add" beside their name, which sends a friend request.
// - Lewis's: their name in another colour.

// For the name itself.
export const NOT_FRIEND_NAME = "in-[[data-names=colour]]:text-shimmer-sky";

// For screen readers, straight after the name.
export function NotFriendNote() {
  return <span className="sr-only"> (not a friend)</span>;
}

// "+ Add", then "Requested"; or "Accept" if they've already asked you. Give it
// key={person.relation}, so it follows a request made elsewhere on the page.
export function AddFriend({ person, className = "" }: { person: Person; className?: string }) {
  const [state, dispatch, pending] = useActionState<FriendButtonState, FormData>(sendFriendRequest, {
    relation: person.relation ?? "none",
  });
  const { relation, error } = state;
  const look = `shrink-0 text-xs font-semibold whitespace-nowrap in-[[data-names=colour]]:hidden ${className}`;
  if (relation === "sent" || relation === "friend") {
    return <span className={`${look} text-text-muted`}>{relation === "sent" ? "Requested" : "Friends"}</span>;
  }
  const asked = relation === "received";
  return (
    <form action={dispatch} className={`inline-flex items-center gap-1.5 ${look}`}>
      <input type="hidden" name="personId" value={person.id} />
      <input type="hidden" name="step" value={asked ? "accept" : "ask"} />
      <button
        type="submit"
        disabled={pending}
        // It looks 24px tall, but can be tapped 10px above and below it too.
        className="relative rounded-full border border-line-strong px-2 py-0.5 text-lilac transition after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:border-focus hover:bg-surface-raised disabled:opacity-60"
      >
        {asked ? "Accept" : "+ Add"}
        <span className="sr-only">{asked ? ` ${person.name}’s friend request` : ` ${person.name} as a friend`}</span>
      </button>
      {error && (
        <span role="status" className="font-medium text-rose-tint-text">
          Didn’t send. Try again.
        </span>
      )}
    </form>
  );
}
