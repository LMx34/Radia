"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { setLike } from "@/features/posts/actions";
import { Avatar } from "@/components/avatar";
import { BottomSheet } from "@/components/bottom-sheet";
import { SantaHeart } from "@/features/festive/santa";
import { HeartIcon } from "@/features/reactions/heart";
import { HEART } from "@/features/reactions/heart-shape";
import { LikersList } from "@/features/reactions/likers-list";
import { NOT_FRIEND_NAME, NotFriendNote } from "@/features/reactions/not-friend";
import { firstNamed, isNotFriend } from "@/features/reactions/people";
import type { Person } from "@/features/reactions/types";
import { LIKE_NOT_SAVED, useInstantLikes, type InstantLikes } from "@/features/reactions/use-likes";

// Likes on a post: double-tap the cover or tap the heart, then "Liked by Sam
// and 3 others" (tap it for the full list). You can't like your own post.
//
// Liking is instant on screen and saved in the background; if saving fails,
// the heart goes back and a short note says so. Everyone who can see the post
// sees every like on it. What it shares with the Midweek Mix's likes is in
// src/features/reactions.

// Someone who liked a post. `name` is null for someone who couldn't be looked
// up.
export type Liker = Person;

type Likes = InstantLikes & { you: Liker; canLike: boolean; author: string };

const LikesContext = createContext<Likes | null>(null);

// A double tap is two taps within this long (ms).
const DOUBLE_TAP_MS = 320;

export function PostLikes({
  pickId,
  author,
  likers,
  you,
  canLike,
  children,
}: {
  pickId: string;
  author: string; // whose post it is, for the heart's label
  likers: Liker[];
  you: Liker;
  canLike: boolean;
  children: ReactNode;
}) {
  const likes = useInstantLikes({ likers, you, canLike, save: (liked) => setLike(pickId, liked) });
  return <LikesContext value={{ ...likes, you, canLike, author }}>{children}</LikesContext>;
}

// Around the album cover: a double tap likes the post (it never unlikes,
// as on Instagram) and a heart bursts out. Taps on the play button don't count.
export function LikeableCover({ children }: { children: ReactNode }) {
  const likes = useContext(LikesContext);
  const lastTap = useRef(0);
  const [bursts, setBursts] = useState<number[]>([]);
  const removeBurst = useCallback((key: number) => {
    setBursts((current) => current.filter((burst) => burst !== key));
  }, []);

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (!likes?.canLike || (event.target as Element).closest("button, a")) return;
    if (event.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (!likes.liked) likes.setLiked(true);
      const key = event.timeStamp;
      setBursts((current) => [...current, key]);
    } else {
      lastTap.current = event.timeStamp;
    }
  }

  return (
    // touch-manipulation: a double tap here likes, rather than zooming in.
    <div
      onClick={onClick}
      data-cover
      className="relative touch-manipulation select-none [-webkit-touch-callout:none]"
    >
      {children}
      {bursts.map((key) => (
        <HeartBurst key={key} burstKey={key} onDone={removeBurst} />
      ))}
    </div>
  );
}

// Little hearts flying out around the big one, evenly spaced.
const SPARKS = [0, 1, 2, 3, 4, 5].map((index) => {
  const angle = ((index * 60 - 90) * Math.PI) / 180;
  return {
    x: Math.round(Math.cos(angle) * 78),
    y: Math.round(Math.sin(angle) * 70),
    colour: index % 2 ? "var(--color-lilac)" : "var(--color-rose)",
  };
});

function HeartBurst({ burstKey, onDone }: { burstKey: number; onDone: (key: number) => void }) {
  const santaClip = useId();
  useEffect(() => {
    const timer = setTimeout(() => onDone(burstKey), 1100);
    return () => clearTimeout(timer);
  }, [burstKey, onDone]);

  return (
    <span aria-hidden="true" data-heart-burst className="pointer-events-none absolute inset-0 grid place-items-center">
      <svg
        viewBox="0 0 24 24"
        className="size-24 text-text new-year:text-champagne drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)] motion-safe:animate-heart-burst motion-reduce:animate-heart-fade"
      >
        <path d={HEART} fill="currentColor" className="christmas:hidden" />
        {/* At Christmas, a Santa bursts out instead, and at New Year the heart
            is champagne gold (src/features/festive). */}
        <SantaHeart heart={HEART} clipId={santaClip} className="hidden christmas:inline" />
      </svg>
      {SPARKS.map((spark, index) => (
        <svg
          key={index}
          viewBox="0 0 24 24"
          className="absolute top-1/2 left-1/2 size-4 opacity-0 motion-safe:animate-heart-spark"
          style={{ "--spark-x": `${spark.x}px`, "--spark-y": `${spark.y}px`, color: spark.colour } as CSSProperties}
        >
          <path d={HEART} fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}

// The heart in the post's action row: tap to like, tap again to unlike. Not
// shown on your own post.
export function LikeButton() {
  const likes = useContext(LikesContext);
  if (!likes?.canLike) return null;
  const { liked, pops, setLiked, author } = likes;
  return (
    <button
      type="button"
      data-action="like"
      aria-pressed={liked}
      aria-label={`Like ${author}’s pick`}
      onClick={() => setLiked(!liked)}
      className="grid size-11 place-items-center rounded-full transition active:scale-90"
    >
      <HeartIcon liked={liked} pops={pops} festive />
    </button>
  );
}

// Under the action row: a few faces of people who liked it and "Liked by Sam
// and 3 others" (nothing if nobody has). Tapping it lists everyone, in a
// sheet that slides up.
export function LikedBy() {
  const likes = useContext(LikesContext);
  const [open, setOpen] = useState(false);
  if (!likes) return null;
  const { likers, you, failed } = likes;

  // A friend if one liked it, otherwise someone else, otherwise you.
  const named = firstNamed(likers, you.id);
  const notFriend = named !== null && isNotFriend(named, you.id);
  const faces = named ? [named, ...likers.filter((person) => person !== named)].slice(0, 3) : [];
  const others = likers.length - 1;

  return (
    <>
      {failed && (
        <p role="status" className="mt-0.5 text-xs text-rose-tint-text">
          {LIKE_NOT_SAVED}
        </p>
      )}
      {named && (
        <button
          type="button"
          data-liked-by
          onClick={() => setOpen(true)}
          className="mt-0.5 flex max-w-full items-center gap-2 rounded-full text-left text-sm text-text-2 hover:text-text"
        >
          <span className="flex shrink-0 -space-x-1.5">
            {faces.map((person) => (
              <span key={person.id} className="rounded-full ring-2 ring-bg">
                <Avatar name={person.name ?? "?"} photo={person.photo} size="xs" />
              </span>
            ))}
          </span>
          <span className="min-w-0">
            Liked by{" "}
            <span className={`font-semibold${notFriend ? ` ${NOT_FRIEND_NAME}` : ""}`}>{nameOf(named, you)}</span>
            {notFriend && <NotFriendNote />}
            {others > 0 && (
              <>
                {" "}
                and <span className="font-semibold">{others === 1 ? "1 other" : `${others} others`}</span>
              </>
            )}
          </span>
        </button>
      )}
      {open && (
        <BottomSheet title="Likes" onClose={() => setOpen(false)}>
          <LikersList likers={likers} you={you} onOpenProfile={() => setOpen(false)} />
        </BottomSheet>
      )}
    </>
  );
}

function nameOf(person: Liker, you: Liker): string {
  if (person.id === you.id) return "you";
  return person.name ?? "someone";
}
