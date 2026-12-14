"use client";

import { useRef, useState, useTransition, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { usePrefersReducedMotion } from "@/features/reveal/clock";
import { useRevealPlaying } from "@/features/reveal/playing";
import { dismissSuggestion, requestSuggestedFriend } from "@/features/suggestions/actions";
import { mutualFriendsLabel } from "@/features/suggestions/label";
import type { Suggestion } from "@/features/suggestions/load";
import { clearRow, markRequested, restoreRow, startQueue, type SuggestionQueue, type SuggestionRow } from "@/features/suggestions/queue";

// "People you might know": five people to add, with more waiting behind them.
// "Add friend" turns a row into a jade "Requested ✓", which can be swiped
// away (or cleared with its ×) to bring in the next person; × on a
// suggestion hides them for good and brings in the next person too. The list
// is this page view's own: it doesn't change when the page's data refreshes,
// and starts again from the server's list on the next visit (but not on
// Back, which returns to the page as it was). On the Feed (`duringReveal`) it
// waits until the Sunday reveal has finished playing, so it never appears
// under posts still being unveiled. With no one left, the whole section goes.
export function SuggestionList(props: {
  suggestions: Suggestion[];
  // On the Feed: whether it was opened as the reveal (/feed?reveal=1).
  duringReveal?: boolean;
  className?: string;
}) {
  // A fresh visit (a link or the tab bar) starts a fresh list; Back and the
  // page's own refreshes keep this one.
  const { bfcacheId } = useRouter();
  return <Suggestions key={bfcacheId} {...props} />;
}

function Suggestions({
  suggestions,
  duringReveal,
  className = "",
}: {
  suggestions: Suggestion[];
  duringReveal?: boolean;
  className?: string;
}) {
  const [queue, setQueue] = useState<SuggestionQueue>(() => startQueue(suggestions));
  // The first rows are simply there; the ones that come in to replace a
  // cleared row arrive with a little entrance.
  const [firstRows] = useState<ReadonlySet<string>>(() => new Set(queue.rows.map((row) => row.person.id)));
  const [hideFailed, setHideFailed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [, startTransition] = useTransition();
  const reduced = usePrefersReducedMotion();
  const playing = useRevealPlaying();

  if (duringReveal !== undefined) {
    // Hidden while posts are still unveiling (before the Feed has said, only
    // the address can tell whether the reveal will play).
    if (playing === null ? duringReveal && !reduced : playing === "playing") return null;
  }

  if (queue.rows.length === 0) return null;

  function clear(id: string) {
    setQueue((before) => clearRow(before, id));
  }

  function hide(row: SuggestionRow) {
    const index = queue.rows.findIndex((each) => each.person.id === row.person.id);
    setHideFailed(false);
    clear(row.person.id);
    startTransition(async () => {
      const { ok } = await dismissSuggestion(row.person.id).catch(() => ({ ok: false }));
      if (ok) return;
      // It wasn't saved: put the person back where they were, and say so.
      setQueue((before) => restoreRow(before, row.person, index));
      setHideFailed(true);
    });
  }

  function requested(person: Suggestion, relation: "sent" | "friend") {
    setQueue((before) => markRequested(before, person.id, relation));
    setAnnouncement(
      relation === "friend" ? `You and ${person.name} are now friends.` : `Friend request sent to ${person.name}.`,
    );
  }

  return (
    <section aria-labelledby="suggestions-heading" className={className}>
      <h2 id="suggestions-heading" className={`mb-3 ${CAPS_LABEL}`}>
        People you might know
      </h2>
      <ul className="flex flex-col divide-y divide-divider overflow-hidden rounded-[18px] border border-line bg-surface">
        {queue.rows.map((row) => (
          <SuggestionItem
            key={row.person.id}
            row={row}
            entering={!firstRows.has(row.person.id)}
            reduced={reduced}
            onRequested={(relation) => requested(row.person, relation)}
            onHide={() => hide(row)}
            onClear={() => clear(row.person.id)}
          />
        ))}
      </ul>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {hideFailed && (
        <p aria-live="polite" className="mt-2 px-1 text-sm text-rose-tint-text">
          We couldn’t hide that suggestion. Please try again.
        </p>
      )}
    </section>
  );
}

// How far a "Requested ✓" row must be swiped to go (in px, or a third of
// its width if that's less), and how long it takes to slide off.
const SWIPE_DISTANCE = 96;
const SLIDE_OFF_MS = 220;

function SuggestionItem({
  row,
  entering,
  reduced,
  onRequested,
  onHide,
  onClear,
}: {
  row: SuggestionRow;
  entering: boolean;
  reduced: boolean;
  onRequested: (relation: "sent" | "friend") => void;
  onHide: () => void;
  onClear: () => void;
}) {
  const { person, status } = row;
  const done = status !== "suggested";
  const [sending, startSending] = useTransition();
  const [failed, setFailed] = useState(false);
  const swipe = useSwipeAway({ enabled: done, reduced, onGone: onClear });

  function add() {
    setFailed(false);
    startSending(async () => {
      const result = await requestSuggestedFriend(person.id).catch(() => ({ ok: false as const }));
      if (result.ok) onRequested(result.relation);
      else setFailed(true);
    });
  }

  const mutuals = mutualFriendsLabel(person.mutualCount);
  const who: ReactNode = (
    <>
      <Avatar name={person.name} photo={person.photo} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{person.name}</span>
        {mutuals && <span className="block truncate text-sm text-text-muted">{mutuals}</span>}
      </span>
    </>
  );

  return (
    <li data-suggestion={person.id} className={entering ? "motion-safe:animate-rise-in" : undefined}>
      <div
        {...swipe.handlers}
        style={swipe.style}
        className={`flex min-h-[60px] items-center gap-1 py-2 pr-1.5 pl-3.5 ${done ? "touch-pan-y select-none" : ""}`}
      >
        {/* Only people you share a group with have a profile you can open. */}
        {person.connected ? (
          <Link
            href={`/people/${person.id}`}
            draggable={false}
            onClick={(event) => {
              // The end of a swipe isn't a tap on their name.
              if (swipe.moved()) event.preventDefault();
            }}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 transition hover:text-lilac-hover"
          >
            {who}
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">{who}</div>
        )}

        {done ? (
          <>
            <span className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-sm font-semibold whitespace-nowrap text-jade motion-safe:animate-heart-pop">
              <TickIcon />
              {status === "friends" ? "Friends" : "Requested"}
            </span>
            <button
              type="button"
              onClick={swipe.slideOff}
              aria-label={`Clear ${person.name} from this list`}
              className="grid size-11 shrink-0 place-items-center rounded-full text-lg text-text-muted transition hover:bg-surface-raised hover:text-text"
            >
              ×
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={add}
              disabled={sending}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-line-strong px-4 text-sm font-semibold whitespace-nowrap text-text transition hover:border-focus hover:bg-surface-raised disabled:opacity-60"
            >
              <PlusIcon />
              Add friend<span className="sr-only">: {person.name}</span>
            </button>
            <button
              type="button"
              onClick={onHide}
              disabled={sending}
              aria-label={`Hide ${person.name} from suggestions`}
              className="grid size-11 shrink-0 place-items-center rounded-full text-xl text-text-muted transition hover:bg-surface-raised hover:text-text disabled:opacity-60"
            >
              ×
            </button>
          </>
        )}
      </div>
      {failed && (
        <p aria-live="polite" className="px-3.5 pb-2 text-right text-xs font-medium text-rose-tint-text">
          That didn’t work. Please try again.
        </p>
      )}
    </li>
  );
}

// Dragging a row sideways: past SWIPE_DISTANCE it slides off and `onGone`
// runs; short of it, it springs back. Mostly-vertical drags are left to the
// page's scrolling. With reduce motion, it goes at once without sliding.
function useSwipeAway({ enabled, reduced, onGone }: { enabled: boolean; reduced: boolean; onGone: () => void }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<-1 | 0 | 1>(0);
  const start = useRef<{ x: number; y: number; id: number; horizontal: boolean | null } | null>(null);
  const travelled = useRef(0);

  function finish(direction: -1 | 1) {
    if (reduced) {
      onGone();
      return;
    }
    setLeaving(direction);
    window.setTimeout(onGone, SLIDE_OFF_MS);
  }

  const handlers = enabled
    ? {
        onPointerDown(event: ReactPointerEvent<HTMLElement>) {
          if (leaving || (event.pointerType === "mouse" && event.button !== 0)) return;
          start.current = { x: event.clientX, y: event.clientY, id: event.pointerId, horizontal: null };
          travelled.current = 0;
        },
        onPointerMove(event: ReactPointerEvent<HTMLElement>) {
          const begun = start.current;
          if (!begun || begun.id !== event.pointerId) return;
          const dx = event.clientX - begun.x;
          const dy = event.clientY - begun.y;
          if (begun.horizontal === null) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            begun.horizontal = Math.abs(dx) > Math.abs(dy);
            if (!begun.horizontal) {
              start.current = null;
              return;
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }
          travelled.current = Math.max(travelled.current, Math.abs(dx));
          setOffset(dx);
        },
        onPointerUp(event: ReactPointerEvent<HTMLElement>) {
          const begun = start.current;
          start.current = null;
          if (!begun?.horizontal) return;
          setDragging(false);
          const width = event.currentTarget.getBoundingClientRect().width;
          const needed = Math.min(SWIPE_DISTANCE, width / 3);
          if (Math.abs(offset) >= needed) finish(offset < 0 ? -1 : 1);
          else setOffset(0);
        },
        onPointerCancel() {
          start.current = null;
          setDragging(false);
          setOffset(0);
        },
      }
    : {};

  const style =
    leaving !== 0
      ? { transform: `translateX(${leaving * 110}%)`, opacity: 0, transition: `transform ${SLIDE_OFF_MS}ms ease-in, opacity ${SLIDE_OFF_MS}ms ease-in` }
      : offset !== 0 || dragging
        ? {
            transform: `translateX(${offset}px)`,
            opacity: Math.max(0.35, 1 - Math.abs(offset) / 300),
            transition: dragging || reduced ? "none" : "transform 200ms ease-out, opacity 200ms ease-out",
          }
        : undefined;

  return {
    handlers,
    style,
    // Whether the last press became a swipe (so it isn't also a tap).
    moved: () => travelled.current > 8,
    // The × on a "Requested ✓" row: slides it off the way a swipe would.
    slideOff: () => finish(1),
  };
}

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
