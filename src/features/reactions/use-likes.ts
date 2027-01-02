import { startTransition, useEffect, useOptimistic, useState } from "react";
import type { Person } from "./types";

export const LIKE_NOT_SAVED = "Couldn’t save that. Please try again.";

// How long that note stays (ms).
const NOTE_MS = 4000;

export type InstantLikes = {
  likers: Person[]; // newest first, as shown now (including a like still saving)
  liked: boolean; // by you
  pops: number; // how many times you've liked it here, to replay the heart's pop
  failed: boolean; // the last like or unlike couldn't be saved (for a few seconds)
  setLiked: (liked: boolean) => void;
};

// Likes that change on screen at once and save in the background. If saving
// fails, the heart goes back and `failed` is true for a few seconds.
export function useInstantLikes({
  likers,
  you,
  canLike,
  save,
}: {
  likers: Person[]; // newest first
  you: Person;
  canLike: boolean; // not your own
  save: (liked: boolean) => Promise<{ ok: boolean }>;
}): InstantLikes {
  // While a like is saving, show it as done. Once saved, the page's fresh
  // data takes over; if it couldn't be saved, this falls back by itself.
  const [shown, showLike] = useOptimistic(likers, (current: Person[], liked: boolean) => {
    const others = current.filter((person) => person.id !== you.id);
    return liked ? [you, ...others] : others;
  });
  const { setLiked, ...saving } = useSaveLike(showLike, save);
  return {
    likers: shown,
    liked: shown.some((person) => person.id === you.id),
    ...saving,
    setLiked: (next) => {
      if (canLike) setLiked(next);
    },
  };
}

// Saving a like or unlike in the background, for anything that can be liked.
// `show` shows it as done meanwhile (from useOptimistic, so it goes back by
// itself).
export function useSaveLike(show: (liked: boolean) => void, save: (liked: boolean) => Promise<{ ok: boolean }>) {
  const [pops, setPops] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), NOTE_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  function setLiked(next: boolean) {
    if (next) setPops((count) => count + 1);
    setFailed(false);
    startTransition(async () => {
      show(next);
      let ok = false;
      try {
        ok = (await save(next)).ok;
      } catch {
        // Offline, say: the heart goes back.
      }
      if (!ok) setFailed(true);
    });
  }

  return { pops, failed, setLiked };
}
