"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { FriendButtons } from "@/features/people/friend-buttons";
import { usePrefersReducedMotion } from "@/features/reveal/clock";
import { useRevealPlaying } from "@/features/reveal/playing";
import { dismissSuggestion } from "@/features/suggestions/actions";
import { mutualFriendsLabel } from "@/features/suggestions/label";
import type { Suggestion } from "@/features/suggestions/load";

// "People you might know": a short list of people to add, each with "Add
// friend" (which turns into "Requested") and × to hide them for good. On the
// Feed (`duringReveal`) it waits until the Sunday reveal has finished
// playing, so it never appears under posts still being unveiled. With no one
// left to suggest, the whole section goes.
export function SuggestionList({
  suggestions,
  duringReveal,
  className = "",
}: {
  suggestions: Suggestion[];
  // On the Feed: whether it was opened as the reveal (/feed?reveal=1).
  duringReveal?: boolean;
  className?: string;
}) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();
  const reduced = usePrefersReducedMotion();
  const playing = useRevealPlaying();

  if (duringReveal !== undefined) {
    // Hidden while posts are still unveiling (before the Feed has said, only
    // the address can tell whether the reveal will play).
    if (playing === null ? duringReveal && !reduced : playing === "playing") return null;
  }

  const shown = suggestions.filter((person) => !dismissed.has(person.id));
  if (shown.length === 0) return null;

  function dismiss(id: string) {
    setFailed(false);
    setDismissed((before) => new Set(before).add(id));
    startTransition(async () => {
      const { ok } = await dismissSuggestion(id).catch(() => ({ ok: false }));
      if (ok) return;
      // It wasn't saved: put the row back, and say so.
      setDismissed((before) => {
        const after = new Set(before);
        after.delete(id);
        return after;
      });
      setFailed(true);
    });
  }

  return (
    <section aria-labelledby="suggestions-heading" className={className}>
      <h2 id="suggestions-heading" className={`mb-3 ${CAPS_LABEL}`}>
        People you might know
      </h2>
      <ul className="flex flex-col divide-y divide-divider overflow-hidden rounded-[18px] border border-line bg-surface">
        {shown.map((person) => {
          const mutuals = mutualFriendsLabel(person.mutualCount);
          const who = (
            <>
              <Avatar name={person.name} photo={person.photo} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{person.name}</span>
                {mutuals && <span className="block truncate text-sm text-text-muted">{mutuals}</span>}
              </span>
            </>
          );
          return (
            <li key={person.id} data-suggestion={person.id} className="flex min-h-[60px] items-center gap-1 py-2 pr-1.5 pl-3.5">
              {/* Only people you share a group with have a profile you can open. */}
              {person.connected ? (
                <Link
                  href={`/people/${person.id}`}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 transition hover:text-lilac-hover"
                >
                  {who}
                </Link>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3">{who}</div>
              )}
              <FriendButtons personId={person.id} name={person.name} relation="none" quiet />
              <button
                type="button"
                onClick={() => dismiss(person.id)}
                aria-label={`Hide ${person.name} from suggestions`}
                className="grid size-11 shrink-0 place-items-center rounded-full text-xl text-text-muted transition hover:bg-surface-raised hover:text-text"
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {failed && (
        <p aria-live="polite" className="mt-2 px-1 text-sm text-rose-tint-text">
          We couldn’t hide that suggestion. Please try again.
        </p>
      )}
    </section>
  );
}
