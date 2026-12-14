"use client";

import { useLayoutEffect } from "react";
import { arrivedByLink, comingBack } from "@/features/navigation/coming-back";
import { clearFeedPlace, placeOnArrival, readFeedPlace, saveFeedPlace, type FeedPlace } from "@/features/navigation/feed-place";
import { postInView } from "@/features/navigation/post-in-view";

// How long to wait for your post to appear (the Feed may still be loading),
// and then how long to keep it in place while the page settles (covers
// loading above it), unless you scroll first.
const WAIT_MS = 8000;
const SETTLE_MS = 2500;

// On the Feed: notes which post you're on as you scroll (and as you tap), and
// puts you back on it when you return to the Feed (see feed-place.ts for when
// it starts at the top instead). Radia keeps recent pages in the background, hidden, so this
// runs each time the Feed is shown again, not just the first time.
export function FeedPlaceKeeper({ revealAt, fromRevealLink }: { revealAt: number; fromRevealLink: boolean }) {
  useLayoutEffect(() => {
    const arrival = placeOnArrival({
      revealAt,
      fromRevealLink,
      comingBack: comingBack(window.location.href),
      byLink: arrivedByLink(window.location.href),
      saved: readFeedPlace(),
    });
    let hold: Hold | null = null;
    if (arrival === "top") {
      clearFeedPlace();
      window.scrollTo(0, 0);
    } else if (arrival !== "stay") {
      hold = holdInPlace(arrival);
    }

    const note = () => {
      // Until your post is back in place, the saved place still stands.
      if (hold?.waiting()) return;
      const post = postInView();
      if (post) saveFeedPlace({ revealAt, postId: post.id, offset: post.offset });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const noteSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(note, 150);
    };
    // A tap or a key may be about to leave the Feed, so note the place now,
    // while the Feed is the only page on screen. Not as you leave: by then
    // the next page can be on screen above the Feed, moving its posts down.
    const noteNow = () => {
      clearTimeout(timer);
      note();
    };
    window.addEventListener("scroll", noteSoon, { passive: true });
    window.addEventListener("pointerdown", noteNow, { capture: true, passive: true });
    window.addEventListener("keydown", noteNow, { capture: true });
    return () => {
      hold?.stop();
      clearTimeout(timer);
      window.removeEventListener("scroll", noteSoon);
      window.removeEventListener("pointerdown", noteNow, { capture: true });
      window.removeEventListener("keydown", noteNow, { capture: true });
    };
  }, [revealAt, fromRevealLink]);

  return null;
}

type Hold = {
  waiting: () => boolean; // still waiting for the post to appear
  stop: () => void;
};

// Scrolls so the post is where it was, once it has appeared, and keeps it
// there for a moment while the page settles, until you scroll or tap
// yourself. If the post never appears (it was deleted, say), it gives up and
// leaves you where you are.
function holdInPlace({ postId, offset }: FeedPlace): Hold {
  const started = performance.now();
  let found: number | null = null;
  let frame = 0;
  let holding = true;
  const align = (): boolean => {
    // The first copy on screen: a post page you've visited keeps its own
    // copy of the post in the background, hidden.
    const post = [...document.querySelectorAll(`article[data-post="${CSS.escape(postId)}"]`)].find(
      (copy) => copy.getClientRects().length > 0 && !copy.closest("[hidden]"),
    );
    if (!post) return false;
    const shift = post.getBoundingClientRect().top - offset;
    if (Math.abs(shift) > 1) window.scrollTo(0, window.scrollY + shift);
    return true;
  };
  const tick = () => {
    if (!holding) return;
    const now = performance.now();
    if (align() && found === null) found = now;
    const done = found === null ? now - started > WAIT_MS : now - found > SETTLE_MS;
    if (done) stop();
    else frame = requestAnimationFrame(tick);
  };
  const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const stop = () => {
    holding = false;
    cancelAnimationFrame(frame);
    events.forEach((type) => window.removeEventListener(type, stop));
  };
  events.forEach((type) => window.addEventListener(type, stop, { passive: true }));
  tick();
  return { waiting: () => holding && found === null, stop };
}
