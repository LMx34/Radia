"use client";

import { useEffect, useId, useRef, useState, useTransition, type RefObject } from "react";
import { useRouter } from "next/navigation";

// How far (px, after the pull's resistance) you pull before letting go
// refreshes, how far the dial can travel, and where it waits while refreshing.
const TRIGGER = 70;
const MAX_PULL = 110;
const RESTING = 64;
const RESISTANCE = 0.5; // the dial moves half as far as your finger
// Spin for at least this long, so a quick refresh still reads as one.
const MIN_SPIN_MS = 650;

// Other parts of the page can ask for the same refresh, with the same dial
// (tapping "Radia" at the top of Home): requestRefresh() sends this event.
const REFRESH_EVENT = "radia:refresh";

// Refreshes the page as pulling down does. If the page has no pull to
// refresh to show the dial, it refreshes anyway, just without it.
export function requestRefresh(refresh: () => void) {
  const event = new Event(REFRESH_EVENT, { cancelable: true });
  const unhandled = window.dispatchEvent(event);
  if (unhandled) refresh();
}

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
//
// `within` puts it inside a panel instead of the page (the Midweek Mix
// pop-out): pulls start in the panel's scrolling parts (marked
// data-pull-scroll) when they're scrolled to their top, and the dial drops
// in at the top of the panel, which must be positioned (relative, absolute…).
export function PullToRefresh({ within }: { within?: RefObject<HTMLElement | null> } = {}) {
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
    const area: HTMLElement | Window | null = within ? within.current : window;
    if (!area) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;
    // Inside a panel: the scrolling part the pull started in.
    let scroller: HTMLElement | null = null;

    const atTop = () => (within ? scroller !== null && scroller.scrollTop <= 0 : window.scrollY <= 0);
    const blocked = () =>
      (window.visualViewport?.scale ?? 1) > 1.01 || // zoomed in
      // The page's own pull waits while anything is open over it.
      (!within &&
        (document.querySelector("dialog[open]") !== null || document.documentElement.style.overflow === "hidden"));

    function reset() {
      start = null;
      pulling = false;
      distance = 0;
      setPull(0);
    }

    function onStart(event: TouchEvent) {
      reset();
      const target = event.target as Element | null;
      scroller = within ? (target?.closest<HTMLElement>("[data-pull-scroll]") ?? null) : null;
      if (refreshingRef.current || event.touches.length !== 1 || !atTop() || blocked()) return;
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

    function refresh() {
      startedAt.current = performance.now();
      setRefreshing(true);
      startTransition(() => router.refresh());
    }

    function onEnd() {
      const ready = pulling && distance >= TRIGGER;
      reset();
      if (ready) refresh();
    }

    // Asked for elsewhere on the page (requestRefresh): handled here, so the
    // dial shows. A refresh already under way is enough.
    function onRequest(event: Event) {
      event.preventDefault();
      if (!refreshingRef.current) refresh();
    }

    // Touch events, typed for whichever is listened to.
    const listen = area.addEventListener.bind(area) as (type: string, listener: (event: TouchEvent) => void, options?: AddEventListenerOptions) => void;
    const unlisten = area.removeEventListener.bind(area) as (type: string, listener: (event: TouchEvent) => void) => void;
    listen("touchstart", onStart, { passive: true });
    listen("touchmove", onMove, { passive: false });
    listen("touchend", onEnd);
    listen("touchcancel", reset);
    // requestRefresh() is for the page's own pull.
    if (!within) window.addEventListener(REFRESH_EVENT, onRequest);
    return () => {
      unlisten("touchstart", onStart);
      unlisten("touchmove", onMove);
      unlisten("touchend", onEnd);
      unlisten("touchcancel", reset);
      if (!within) window.removeEventListener(REFRESH_EVENT, onRequest);
    };
  }, [router, within]);

  const ready = pull >= TRIGGER;
  const offset = refreshing ? RESTING : pull;

  return (
    <>
      {/* The outer box stays put at the top of the screen (or the panel), and
          only the dial inside it moves. Next.js scrolls a page into view as
          you arrive if any of its top-level elements starts above the screen,
          and this comes first on its pages: a box tucked above the screen
          pushed the "Radia" header and the Midweek Mix bar off the Feed
          (Lewis, 15 December 2026). */}
      <div
        aria-hidden="true"
        data-pull-refresh={refreshing ? "refreshing" : pull > 0 ? (ready ? "ready" : "pulling") : "idle"}
        className={`pointer-events-none ${within ? "absolute z-10" : "fixed z-40"} inset-x-0 top-0 flex justify-center`}
      >
        <div
          className={pull > 0 ? "" : "transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none"}
          style={{
            // Tucked just above the screen (or the panel) until you pull.
            transform: within
              ? `translateY(${offset - 48}px)`
              : `translateY(calc(env(safe-area-inset-top) + ${offset - 48}px))`,
            opacity: refreshing ? 1 : pull > 0 ? Math.max(0.35, Math.min(1, pull / TRIGGER)) : 0,
          }}
        >
          <div
            className={`grid size-11 place-items-center rounded-full bg-surface shadow-lg shadow-black/50 ring-1 transition-[box-shadow] ${ready || refreshing ? "ring-lilac/60" : "ring-lilac/20"}`}
          >
            <div
              className={refreshing ? "motion-safe:animate-spin motion-reduce:animate-pulse" : ""}
              style={refreshing ? undefined : { transform: `rotate(${(pull / TRIGGER) * 300}deg)` }}
            >
              <DialKnob />
            </div>
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {refreshing ? "Refreshing…" : ""}
      </p>
    </>
  );
}

// A small version of the stereo's knobs: a dotted ring, the knurled
// rose-gold knob with its dark cap, and its lilac pointer. (Its gradients
// have their own names, as the page and a panel can each have a dial.)
function DialKnob() {
  const id = useId();
  const metal = `${id}-metal`;
  const cap = `${id}-cap`;
  return (
    <svg viewBox="0 0 40 40" className="size-8">
      <defs>
        <linearGradient id={metal} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1e2de" />
          <stop offset="0.55" stopColor="#ad918e" />
          <stop offset="1" stopColor="#e4d3cf" />
        </linearGradient>
        <linearGradient id={cap} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#382e3c" />
          <stop offset="1" stopColor="#0f0d11" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="18.5" fill="none" stroke="#4a3f4f" strokeWidth="1.4" strokeDasharray="1 3" />
      <circle cx="20" cy="20" r="14" fill={`url(#${metal})`} stroke="#0a090c" strokeWidth="0.6" />
      <circle cx="20" cy="20" r="13" fill="none" stroke="#ad918e" strokeWidth="1.6" strokeDasharray="1 1.2" opacity="0.8" />
      <circle cx="20" cy="20" r="10" fill={`url(#${cap})`} />
      <line x1="20" y1="11.5" x2="20" y2="15.5" stroke="var(--color-lilac)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
