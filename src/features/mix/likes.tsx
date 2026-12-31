"use client";

import { startTransition, useEffect, useOptimistic, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "@/components/avatar";
import { BottomSheet } from "@/components/bottom-sheet";
import { HEART } from "@/features/posts/likes";
import { setMixLike } from "./actions";
import type { RackLike } from "./load-rack";
import type { RackAnswer } from "./rack";

// Likes on a Midweek Mix answer (Lewis, 20 December 2026): a heart on its own
// row just above the song's title, lined up with its first letter, and beside
// it how many likes you can see (nothing at all with none). Tap the heart to
// like, again to unlike; tap the number for everyone who liked it, newest
// first, in a sheet that slides up. Like a post's likes:
// - You can't like your own answer: its heart shows, but does nothing.
// - Liking is instant on screen and saved in the background; if saving
//   fails, the heart goes back and a short note says so.
// - The database decides which likes you see: only those from your people
//   (and your own), or every like on your own answer.
// - Nobody is notified.
// The heart and the number are buttons, so tapping them never moves the
// story on (see the story's tap in player-view.tsx). Render it with
// key={answer.id}, so each answer starts afresh.

type You = { id: string; name: string; photo: string | null };

export function MixLikes({ answer, likes, you }: { answer: RackAnswer; likes: RackLike[]; you: You }) {
  const mine = likes.filter((like) => like.answerId === answer.id);
  // While a like is saving, show it as done. Once saved, the page's fresh
  // data takes over; if it couldn't be saved, this falls back by itself.
  const [shown, showLike] = useOptimistic(mine, (current: RackLike[], liked: boolean) => {
    const others = current.filter((like) => like.userId !== you.id);
    if (!liked) return others;
    return [{ answerId: answer.id, userId: you.id, name: you.name, photo: you.photo, likedAt: Date.now() }, ...others];
  });
  const [pops, setPops] = useState(0);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const liked = shown.some((like) => like.userId === you.id);
  const canLike = !answer.mine;

  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 4000);
    return () => clearTimeout(timer);
  }, [failed]);

  function toggle() {
    if (!canLike) return;
    const next = !liked;
    if (next) setPops((count) => count + 1);
    setFailed(false);
    startTransition(async () => {
      showLike(next);
      let ok = false;
      try {
        ok = (await setMixLike(answer.id, next)).ok;
      } catch {
        // Offline, say: the heart goes back.
      }
      if (!ok) setFailed(true);
    });
  }

  return (
    // It floats (Lewis, 20 December 2026): a zero-height anchor just above
    // the title, with the heart and number sitting on top of whatever is
    // behind them (the space under the cover, or on a short screen the
    // cover's bottom edge), so the story's layout is exactly as it was.
    // -ml-2.5: the heart (24px in its 44px button) lines up with the title's
    // first letter. The number sits at the left of its own 44px button, so
    // it's about 6px from the heart.
    <div data-part="likes" className="relative z-10 h-0 shrink-0">
      <div className="absolute bottom-0 left-0 -ml-2.5 flex items-center whitespace-nowrap">
        <button
          type="button"
          data-part="like"
          aria-pressed={liked}
          aria-label={canLike ? `Like ${answer.name}’s answer` : "Likes on your answer"}
          disabled={!canLike}
          onClick={toggle}
          className="grid size-11 place-items-center rounded-full transition enabled:active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac motion-reduce:transition-none"
        >
          <svg
            key={liked ? `on-${pops}` : "off"}
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={`size-6 drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)] ${liked ? `text-rose ${pops > 0 ? "motion-safe:animate-heart-pop" : ""}` : canLike ? "text-text hover:text-lilac-hover" : "text-text-muted"}`}
          >
            <path
              d={HEART}
              fill={liked ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth={liked ? 0 : 1.8}
              strokeLinejoin="round"
            />
          </svg>
        </button>
        {shown.length > 0 && (
          <button
            type="button"
            data-part="like-count"
            aria-label={`${shown.length} ${shown.length === 1 ? "like" : "likes"}: see who`}
            onClick={() => setOpen(true)}
            className="-ml-1.5 flex min-h-11 min-w-11 items-center rounded-full pr-1.5 pl-0.5 text-sm font-semibold text-text-2 tabular-nums [text-shadow:0_1px_3px_rgb(0_0_0/0.6)] transition hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
          >
            {shown.length}
          </button>
        )}
        {failed && (
          <p role="status" className="ml-1 text-xs text-rose-tint-text">
            Couldn’t save that. Please try again.
          </p>
        )}
      </div>
      {open && <LikesSheet likes={shown} you={you} onClose={() => setOpen(false)} />}
    </div>
  );
}

// Keeps a tap or a drag in the sheet to itself, so it never reaches the story
// (which would move on) or the pop-out (which would start closing).
const keep = (event: SyntheticEvent) => event.stopPropagation();

// Everyone who liked the answer, newest first. It's put straight into the
// page (outside the pop-out), so the pop-out's own swipes and scrolling never
// see it. Names aren't links: the stories stay open underneath.
function LikesSheet({ likes, you, onClose }: { likes: RackLike[]; you: You; onClose: () => void }) {
  return createPortal(
    <div onClick={keep} onPointerDown={keep} onTouchStart={keep}>
      <BottomSheet title="Likes" onClose={onClose}>
        <ul data-likers className="flex flex-col">
          {likes.map((like) => (
            <li
              key={like.userId}
              className={`flex items-center gap-3 px-2 py-2 ${like.name === null ? "text-text-muted" : ""}`}
            >
              <Avatar name={like.name ?? "?"} photo={like.photo} size="md" />
              <span className="min-w-0 truncate font-semibold">{like.name ?? "Someone"}</span>
              {like.userId === you.id && (
                <span className="shrink-0 rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text">
                  You
                </span>
              )}
            </li>
          ))}
        </ul>
      </BottomSheet>
    </div>,
    document.body,
  );
}
