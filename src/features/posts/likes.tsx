"use client";

import Link from "next/link";
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useId,
  useOptimistic,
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

// Likes on a post: double-tap the cover or tap the heart, then "Liked by Sam
// and 3 others" (tap it for the full list). You can't like your own post.
//
// Liking is instant on screen and saved in the background; if saving fails,
// the heart goes back and a short note says so. The database decides which
// likes you see: only those from people you're connected to (and your own),
// or every like on your own post.

// Someone who liked a post. `name` is null for someone whose profile you
// can no longer see (only on your own post, after they've unfriended you).
export type Liker = { id: string; name: string | null; photo: string | null };

type Likes = {
  likers: Liker[]; // newest first, as shown now (including a like still saving)
  you: Liker;
  liked: boolean;
  canLike: boolean;
  author: string;
  pops: number; // how many times you've liked it here, to replay the heart's pop
  failed: boolean; // the last like or unlike couldn't be saved
  setLiked: (liked: boolean) => void;
};

const LikesContext = createContext<Likes | null>(null);

// A double tap is two taps within this long (ms).
const DOUBLE_TAP_MS = 320;

// The heart's shape (also the Midweek Mix's, src/features/mix/likes.tsx).
export const HEART =
  "M12 20.6c-.3 0-.6-.1-.8-.3C6.4 16.1 3 13.1 3 9.3 3 6.6 5.1 4.5 7.7 4.5c1.7 0 3.2.8 4.3 2.2 1.1-1.4 2.6-2.2 4.3-2.2 2.6 0 4.7 2.1 4.7 4.8 0 3.8-3.4 6.8-8.2 11-.2.2-.5.3-.8.3z";

// A small sparkle in the dip at the top of the heart (New Year only).
const SPARKLE = "M12 0.4L12.7 2.6L14.9 3.3L12.7 4L12 6.2L11.3 4L9.1 3.3L11.3 2.6Z";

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
  // While a like is saving, show it as done. Once saved, the page's fresh
  // data takes over; if it couldn't be saved, this falls back by itself.
  const [shown, showLike] = useOptimistic(likers, (current: Liker[], liked: boolean) =>
    liked
      ? [you, ...current.filter((person) => person.id !== you.id)]
      : current.filter((person) => person.id !== you.id),
  );
  const [pops, setPops] = useState(0);
  const [failed, setFailed] = useState(false);
  const liked = shown.some((person) => person.id === you.id);

  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 4000);
    return () => clearTimeout(timer);
  }, [failed]);

  const setLiked = useCallback(
    (next: boolean) => {
      if (!canLike) return;
      if (next) setPops((count) => count + 1);
      setFailed(false);
      startTransition(async () => {
        showLike(next);
        let ok = false;
        try {
          ok = (await setLike(pickId, next)).ok;
        } catch {
          // Offline, say: the heart goes back.
        }
        if (!ok) setFailed(true);
      });
    },
    [canLike, pickId, showLike],
  );

  return (
    <LikesContext value={{ likers: shown, you, liked, canLike, author, pops, failed, setLiked }}>
      {children}
    </LikesContext>
  );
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
  const santaClip = useId();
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
      <svg
        key={liked ? `on-${pops}` : "off"}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`size-6 ${liked ? `text-rose new-year:text-champagne ${pops > 0 ? "motion-safe:animate-heart-pop" : ""}` : "text-text hover:text-lilac-hover"}`}
      >
        <path
          d={HEART}
          fill={liked ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={liked ? 0 : 1.8}
          strokeLinejoin="round"
          className={liked ? "christmas:hidden" : undefined}
        />
        {/* At Christmas, a liked heart is filled with a red Santa. At New
            Year it's champagne gold, with a sparkle twinkling above it. */}
        {liked && <SantaHeart heart={HEART} clipId={santaClip} className="hidden christmas:inline" />}
        {liked && (
          <path
            d={SPARKLE}
            fill="currentColor"
            className="hidden origin-center motion-safe:animate-twinkle new-year:inline"
          />
        )}
      </svg>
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

  // Name someone else if anyone else liked it, otherwise you.
  const named = likers.find((person) => person.id !== you.id) ?? likers[0];
  const faces = named ? [named, ...likers.filter((person) => person !== named)].slice(0, 3) : [];
  const others = likers.length - 1;

  return (
    <>
      {failed && (
        <p role="status" className="mt-0.5 text-xs text-rose-tint-text">
          Couldn’t save that. Please try again.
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
            Liked by <span className="font-semibold">{nameOf(named, you)}</span>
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
          <ul data-likers className="flex flex-col">
            {likers.map((person) => {
              const row = (
                <>
                  <Avatar name={person.name ?? "?"} photo={person.photo} size="md" />
                  <span className="min-w-0 truncate font-semibold">{person.name ?? "Someone"}</span>
                  {person.id === you.id && (
                    <span className="shrink-0 rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text">
                      You
                    </span>
                  )}
                </>
              );
              return (
                <li key={person.id}>
                  {person.name === null ? (
                    <div className="flex items-center gap-3 px-2 py-2 text-text-muted">{row}</div>
                  ) : (
                    <Link
                      href={`/people/${person.id}`}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-3 rounded-[14px] px-2 py-2 transition hover:bg-surface-raised active:bg-lilac-tint"
                    >
                      {row}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </BottomSheet>
      )}
    </>
  );
}

function nameOf(person: Liker, you: Liker): string {
  if (person.id === you.id) return "you";
  return person.name ?? "someone";
}
