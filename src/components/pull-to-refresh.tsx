"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

// How far (px, after the pull's resistance) you pull before letting go
// refreshes, how far the dial can travel, and where it waits while refreshing.
const TRIGGER = 70;
const MAX_PULL = 110;
const RESTING = 64;
const RESISTANCE = 0.5; // the dial moves half as far as your finger
// Spin for at least this long, so a quick refresh still reads as one.
const MIN_SPIN_MS = 650;

// Pull down from the top of the page to refresh it, like Instagram: a small
// stereo dial drops in from the top, turns as you pull, and spins while the
// page fetches its data again. It refreshes the data (new posts, likes,
// comments, friend requests) without reloading the app, so whatever you've
// typed or opened stays put. It's for touch screens, and works in the
// iPhone Home Screen app, which has no refresh button.
//
// It only starts when the page is already at the very top as your finger
// goes down (never partway through scrolling further down), and never while
// a slide-up sheet or the first-run setup is open.
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0); // px, while pulling
  const [refreshing, setRefreshing] = useState(false);
  const [pending, startTransition] = useTransition();
  const refreshingRef = useRef(false);
  const startedAt = useRef(0);

  useEffect(() => {
    refreshingRef.current = refreshing;
  }, [refreshing]);

  // Finish once the new data is on screen (and the dial has spun a moment).
  useEffect(() => {
    if (!refreshing || pending) return;
    const wait = Math.max(0, MIN_SPIN_MS - (performance.now() - startedAt.current));
    const timer = window.setTimeout(() => setRefreshing(false), wait);
    return () => window.clearTimeout(timer);
  }, [refreshing, pending]);

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;

    const atTop = () => window.scrollY <= 0;
    const blocked = () =>
      document.querySelector("dialog[open]") !== null ||
      document.documentElement.style.overflow === "hidden" ||
      (window.visualViewport?.scale ?? 1) > 1.01; // zoomed in

    function reset() {
      start = null;
      pulling = false;
      distance = 0;
      setPull(0);
    }

    function onStart(event: TouchEvent) {
      reset();
      if (refreshingRef.current || event.touches.length !== 1 || !atTop() || blocked()) return;
      const target = event.target as Element | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    }

    function onMove(event: TouchEvent) {
      if (!start) return;
      if (event.touches.length !== 1) return reset(); // a pinch
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        // The first movement decides: straight down from the top is a pull.
        // Anything else (scrolling down the page, a sideways swipe) is left
        // to the browser.
        if (dy <= 0 || Math.abs(dx) > dy || !atTop() || !event.cancelable) {
          start = null;
          return;
        }
        pulling = true;
      }
      // Instead of the page's own bounce, or the browser reloading everything.
      if (event.cancelable) event.preventDefault();
      distance = Math.min(MAX_PULL, Math.max(0, dy) * RESISTANCE);
      setPull(distance);
    }

    function onEnd() {
      const refresh = pulling && distance >= TRIGGER;
      reset();
      if (!refresh) return;
      startedAt.current = performance.now();
      setRefreshing(true);
      startTransition(() => router.refresh());
    }

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [router]);

  const ready = pull >= TRIGGER;
  const offset = refreshing ? RESTING : pull;

  return (
    <>
      <div
        aria-hidden="true"
        data-pull-refresh={refreshing ? "refreshing" : pull > 0 ? (ready ? "ready" : "pulling") : "idle"}
        className={`pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center ${pull > 0 ? "" : "transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none"}`}
        style={{
          // Tucked just above the screen until you pull.
          transform: `translateY(calc(env(safe-area-inset-top) + ${offset - 48}px))`,
          opacity: refreshing ? 1 : pull > 0 ? Math.max(0.35, Math.min(1, pull / TRIGGER)) : 0,
        }}
      >
        <div
          className={`grid size-11 place-items-center rounded-full bg-plum shadow-lg shadow-black/50 ring-1 transition-[box-shadow] ${ready || refreshing ? "ring-lilac/60" : "ring-lilac/20"}`}
        >
          <div
            className={refreshing ? "motion-safe:animate-spin motion-reduce:animate-pulse" : ""}
            style={refreshing ? undefined : { transform: `rotate(${(pull / TRIGGER) * 300}deg)` }}
          >
            <DialKnob />
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {refreshing ? "Refreshing…" : ""}
      </p>
    </>
  );
}

// A small version of the stereo's knobs: a dotted lilac ring, the knurled
// knob, and its red pointer.
function DialKnob() {
  return (
    <svg viewBox="0 0 40 40" className="size-8">
      <defs>
        <radialGradient id="radia-pull-dial" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#dccbff" />
          <stop offset="1" stopColor="#8d6fd3" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="18.5" fill="none" stroke="#c7a8ff" strokeOpacity="0.6" strokeWidth="1.2" strokeDasharray="1 3" />
      <circle cx="20" cy="20" r="14" fill="url(#radia-pull-dial)" />
      <circle
        cx="20"
        cy="20"
        r="12.8"
        fill="none"
        stroke="#6b4bb0"
        strokeOpacity="0.7"
        strokeWidth="2.4"
        strokeDasharray="1.2 1.2"
      />
      <circle cx="20" cy="20" r="7.5" fill="url(#radia-pull-dial)" stroke="#8a6ad0" strokeWidth="0.8" />
      <line x1="20" y1="19" x2="20" y2="8.5" stroke="#ff3347" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
