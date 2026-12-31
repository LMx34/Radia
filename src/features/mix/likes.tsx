"use client";

import { useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { BottomSheet } from "@/components/bottom-sheet";
import { HeartIcon } from "@/features/reactions/heart";
import { LikersList } from "@/features/reactions/likers-list";
import type { Person } from "@/features/reactions/types";
import { LIKE_NOT_SAVED, useInstantLikes } from "@/features/reactions/use-likes";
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
// story on (see the story's tap in use-story-steps.ts). Render it with
// key={answer.id}, so each answer starts afresh.

export function MixLikes({ answer, likes, you }: { answer: RackAnswer; likes: RackLike[]; you: Person }) {
  const [open, setOpen] = useState(false);
  const canLike = !answer.mine;
  const { likers, liked, pops, failed, setLiked } = useInstantLikes({
    likers: likes
      .filter((like) => like.answerId === answer.id)
      .map(({ userId, name, photo }) => ({ id: userId, name, photo })),
    you,
    canLike,
    save: (next) => setMixLike(answer.id, next),
  });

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
          onClick={() => setLiked(!liked)}
          className="grid size-11 place-items-center rounded-full transition enabled:active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac motion-reduce:transition-none"
        >
          <HeartIcon
            liked={liked}
            pops={pops}
            idle={canLike ? "text-text hover:text-lilac-hover" : "text-text-muted"}
            className="drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)]"
          />
        </button>
        {likers.length > 0 && (
          <button
            type="button"
            data-part="like-count"
            aria-label={`${likers.length} ${likers.length === 1 ? "like" : "likes"}: see who`}
            onClick={() => setOpen(true)}
            className="-ml-1.5 flex min-h-11 min-w-11 items-center rounded-full pr-1.5 pl-0.5 text-sm font-semibold text-text-2 tabular-nums [text-shadow:0_1px_3px_rgb(0_0_0/0.6)] transition hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
          >
            {likers.length}
          </button>
        )}
        {failed && (
          <p role="status" className="ml-1 text-xs text-rose-tint-text">
            {LIKE_NOT_SAVED}
          </p>
        )}
      </div>
      {open && <LikesSheet likers={likers} you={you} onClose={() => setOpen(false)} />}
    </div>
  );
}

// Keeps a tap or a drag in the sheet to itself, so it never reaches the story
// (which would move on) or the pop-out (which would start closing).
const keep = (event: SyntheticEvent) => event.stopPropagation();

// Everyone who liked the answer, newest first. It's put straight into the
// page (outside the pop-out), so the pop-out's own swipes and scrolling never
// see it. Names aren't links: the stories stay open underneath.
function LikesSheet({ likers, you, onClose }: { likers: Person[]; you: Person; onClose: () => void }) {
  return createPortal(
    <div onClick={keep} onPointerDown={keep} onTouchStart={keep}>
      <BottomSheet title="Likes" onClose={onClose}>
        <LikersList likers={likers} you={you} />
      </BottomSheet>
    </div>,
    document.body,
  );
}
