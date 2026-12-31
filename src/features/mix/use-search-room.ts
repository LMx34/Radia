"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { keepShowing, scrollToShow } from "@/lib/keyboard";
import type { SongSummary } from "@/lib/music/service";
import { searchMakesRoom, SETTLE_MS } from "./search-room";

// Making room for the song search's results above a phone's keyboard: while
// `makingRoom`, the prompt, and the caption and Submit, step aside, until the
// search is settled (searchMakesRoom decides, see search-room.ts). Everything
// comes back then, and the chosen song is kept in view. (On a computer
// nothing moves.)
//
// `boxId` is the search box, and `scrollRef` the part its results scroll in.
export function useSearchRoom({
  query,
  chosen,
  boxId,
  scrollRef,
}: {
  query: string;
  chosen: SongSummary | null;
  boxId: string;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const [focused, setFocused] = useState(false);
  const [phone, setPhone] = useState(false);
  const [settled, setSettled] = useState(true);
  // Which time the box has had the keyboard, so a wait from an earlier time
  // (see SETTLE_MS) is dropped.
  const focusCount = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  const makingRoom = searchMakesRoom({ phone, focused, query, settled });

  // On a phone, keeps the chosen song in view whenever the part it scrolls
  // in changes size: when the prompt and the caption and Submit come back
  // above and below it, the keyboard going, or the keyboard coming up for
  // the caption.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !phone || !chosen || makingRoom) return;
    return keepShowing(scroller, () => {
      const row = scroller.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (row) scrollToShow(scroller, row);
    });
  }, [scrollRef, phone, chosen, makingRoom]);

  // Making room moves the search box up, and iPhones don't adjust the scroll
  // for that, so the list goes back to the top: the box sits under the top
  // bar.
  useLayoutEffect(() => {
    if (makingRoom) scrollRef.current?.scrollTo({ top: 0 });
  }, [scrollRef, makingRoom]);

  // The search box has the keyboard.
  function startSearching() {
    setPhone(window.matchMedia("(pointer: coarse)").matches);
    setFocused(true);
    setSettled(false);
    focusCount.current += 1;
    clearTimeout(settleTimer.current);
  }

  // The keyboard going settles the search only if a song is still chosen
  // from before, and only after a moment, so a tap on a result lands first.
  function stopTyping() {
    setFocused(false);
    if (!chosen) return;
    const count = focusCount.current;
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      if (focusCount.current === count) setSettled(true);
    }, SETTLE_MS);
  }

  // Choosing a song settles the search and puts the keyboard away (if
  // tapping it hasn't already), so the caption and Submit show.
  function settle() {
    setSettled(true);
    if (document.activeElement instanceof HTMLElement && document.activeElement.id === boxId) {
      document.activeElement.blur();
    }
  }

  return { phone, makingRoom, startSearching, stopTyping, settle };
}
