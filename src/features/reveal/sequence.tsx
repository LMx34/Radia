"use client";

import { Children, Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { recordRevealOpenWhenSeen } from "@/features/analytics/reveal-opens";
import { Burst } from "@/features/reveal/burst";
import { markRevealSeen, usePrefersReducedMotion } from "@/features/reveal/clock";
import { RevealHeld } from "@/features/reveal/held";
import { setNothingToReveal, setRevealPlaying } from "@/features/reveal/playing";
import { saveRevealProgress, useRevealProgress } from "@/features/reveal/progress";

// A pause before each post unveils, so they arrive one at a time.
const PAUSE_MS = 650;

// The Feed's posts. Opened with `play` (from "See the reveal"), each post
// starts sealed (blurred, under a spinning record) and unveils in turn as it
// comes into view, with a burst of confetti once the last one is shown.
// "Replay the reveal" runs it again. Opening the Feed marks this week's
// reveal as watched on this device, so Home stops showing "The picks are in!".
// Coming back to it carries on where you'd got to on this device (see
// progress.ts): posts already unveiled stay unveiled, and nothing replays
// (the burst removes itself once it's over, so it can't play again either).
export function RevealSequence({
  revealAt,
  play,
  children,
  after,
}: {
  revealAt: number;
  play: boolean;
  children: ReactNode;
  // Something to show after a post (by its index, from 0) that isn't a post
  // itself: it's never sealed, unveiled or counted (the Feed's notifications
  // pill, which hides itself while the reveal plays).
  after?: Readonly<Record<number, ReactNode>>;
}) {
  const posts = Children.toArray(children);
  const reduced = usePrefersReducedMotion();
  // Something's open over the Feed (the golden record's introduction).
  const held = useContext(RevealHeld);
  // Posts unveiled on this visit, and before it on this device: those stay
  // unveiled. The burst only follows the last post unveiling on this visit.
  const [unveiled, setUnveiled] = useState(play ? 0 : posts.length);
  const already = useRevealProgress(revealAt, play);
  const shown = Math.max(unveiled, already);
  const [round, setRound] = useState(0); // goes up with each replay
  const cards = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => markRevealSeen(revealAt), [revealAt]);
  // And tells the server, for the admin centre's reveal open rate.
  useEffect(() => recordRevealOpenWhenSeen(revealAt), [revealAt]);

  // Unveil the next post once it's on screen (or has been scrolled past).
  useEffect(() => {
    const card = cards.current[shown];
    if (held || shown >= posts.length || !card) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (entry.isIntersecting || entry.boundingClientRect.bottom < 0) {
          timer = setTimeout(() => {
            setUnveiled((count) => Math.max(count, shown + 1));
            if (play) saveRevealProgress(revealAt, shown + 1);
          }, PAUSE_MS);
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(card);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [held, shown, posts.length, round, play, revealAt]);

  const animating = play && !reduced;
  const finished = shown >= posts.length;

  // Tells what steps aside while the reveal plays (the Midweek Mix bar)
  // whether it is, before the screen is drawn (see playing.ts).
  const playing = !animating ? "over" : finished ? "finished" : "playing";
  useLayoutEffect(() => {
    setRevealPlaying(revealAt, playing);
    return () => setRevealPlaying(revealAt, null);
  }, [revealAt, playing]);

  return (
    <>
      {animating && (
        <button
          type="button"
          onClick={() => {
            setUnveiled(0);
            setRound((count) => count + 1);
            saveRevealProgress(revealAt, 0);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          disabled={!finished}
          className="mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong bg-lilac-tint px-4 text-sm font-medium text-lilac-tint-text transition hover:bg-surface-raised disabled:opacity-40"
        >
          <span aria-hidden="true">↻</span> Replay the reveal
        </button>
      )}
      <div className="flex flex-col gap-5">
        {posts.map((post, index) => {
          const sealed = animating && index >= shown;
          // Unveiled on an earlier visit: on a full page load these start
          // sealed (the server can't know this device's progress), so they
          // switch straight to unveiled rather than unveiling again.
          const restored = index < already && index >= unveiled;
          return (
            <Fragment key={index}>
            <div
              ref={(card) => {
                cards.current[index] = card;
              }}
              data-state={sealed ? "sealed" : "shown"}
              className="group/reveal relative"
            >
              {/* The frame keeps the blur inside the card's rounded edges.
                  Once it's shown, your golden record's glow may spill out. */}
              <div className="overflow-hidden rounded-t-[18px] group-data-[state=shown]/reveal:has-data-golden:overflow-visible">
                <div
                  inert={sealed}
                  className={`transition duration-700 ease-out group-data-[state=sealed]/reveal:scale-105 group-data-[state=sealed]/reveal:blur-xl group-data-[state=sealed]/reveal:saturate-50 motion-reduce:transition-none ${restored ? "transition-none!" : ""}`}
                >
                  {post}
                </div>
              </div>
              {animating && <SealedCover instant={restored} />}
            </div>
            {after?.[index]}
            </Fragment>
          );
        })}
      </div>
      {animating && unveiled >= posts.length && posts.length > 0 && <Burst key={round} className="fixed inset-0 z-30" />}
    </>
  );
}

// For the Feed with no posts, or when they couldn't load: there's nothing to reveal, so what steps aside
// while a reveal plays (the Midweek Mix bar) needn't (see playing.ts).
export function NothingToReveal() {
  useLayoutEffect(() => {
    setNothingToReveal(true);
    return () => setNothingToReveal(false);
  }, []);
  return null;
}

// What a post looks like before it's unveiled: a spinning record. `instant`
// skips the fade (see `restored` above).
function SealedCover({ instant }: { instant: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-t-[18px] transition-opacity duration-500 group-data-[state=shown]/reveal:opacity-0 motion-reduce:transition-none ${instant ? "transition-none!" : ""}`}
    >
      <svg viewBox="0 0 100 100" className="size-24 drop-shadow-xl motion-safe:animate-spin-slow">
        <circle cx="50" cy="50" r="48" fill="var(--color-bg)" />
        {[40, 33, 26].map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="var(--color-lilac)" strokeOpacity="0.18" strokeWidth="1" />
        ))}
        <circle cx="50" cy="50" r="16" fill="var(--color-lilac)" />
        <path d="M50 37a13 13 0 0 1 11 6" fill="none" stroke="var(--color-on-lilac)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="50" cy="50" r="3" fill="var(--color-bg)" />
      </svg>
      <p className="rounded-full bg-bg/75 px-4 py-1.5 text-[11px] font-semibold tracking-[1px] text-lilac uppercase">
        Revealing…
      </p>
    </div>
  );
}
