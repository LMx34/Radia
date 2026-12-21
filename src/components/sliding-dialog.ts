"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject, type SyntheticEvent } from "react";

// How far (px) a dialog must be dragged down, or how fast (px per ms), to close.
const CLOSE_DISTANCE = 90;
const CLOSE_SPEED = 0.6;
const SLIDE_MS = 280;
// The phone's keyboard counts as up when it hides more than this (px).
const KEYBOARD_MIN = 120;
// How long (ms) to keep fitting the screen while a phone's keyboard slides.
const KEYBOARD_SLIDE_MS = 800;

// What the slide-up sheet (`bottom-sheet.tsx`) and the Midweek Mix pop-out
// share: a <dialog> over the dimmed page that slides up as it opens, slides
// away before it closes, and can be dragged down to close.
//
// - Opening: `showModal` (so the page behind can't be tapped), the page
//   locked from scrolling, and the cursor on `focusOnOpen` (a selector) or
//   else the title, so the keyboard stays down unless asked for.
// - It always fits the part of the screen you can see (CSS variables
//   --dialog-top and --dialog-height on the dialog, and `data-keyboard`
//   while a phone's keyboard is up).
// - `close()` slides it away, then calls `onClosed`. Esc and Android's back
//   button do the same; if the browser closes it anyway, `onClosed` is
//   called at once.
// - Dragging starts where `canDrag` allows, follows the finger, and closes
//   past a distance or with a quick flick, or springs back.
// - With `pullFrom` (the Midweek Mix pop-out, Lewis, 15 December 2026), a
//   finger can also drag it down from inside that element's scrolling parts
//   (marked data-pull-scroll), like closing an Instagram story: only when the
//   part is already scrolled to its very top as the finger goes down, and
//   only if the first movement is downward, and never while the keyboard is
//   up or from a part marked data-keep-open. Anything else (scrolling, a sideways swipe, a pull partway down) is
//   left to the browser. This uses
//   touch events, as a phone stops sending pointer events once it starts
//   scrolling something.
// - When it goes (unmounted, hidden by Next.js, or `enabled` turns false),
//   the page is unlocked and put back exactly where it was (a phone's
//   keyboard can nudge it), and a close still sliding is dropped, so
//   `onClosed` never runs after the dialog has gone.
export function useSlidingDialog({
  titleId,
  onClosed,
  focusOnOpen,
  startShown = false,
  enabled = true,
  canDrag,
  pullFrom,
}: {
  titleId: string;
  onClosed: () => void;
  focusOnOpen?: string;
  startShown?: boolean; // appear in place rather than sliding up (opening with the keyboard)
  enabled?: boolean;
  canDrag: (target: Element) => boolean;
  pullFrom?: RefObject<HTMLElement | null>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(startShown);
  const [drag, setDrag] = useState<number | null>(null); // px dragged down, while dragging
  const dragStart = useRef<{ y: number; time: number } | null>(null);
  const closing = useRef(false);
  const active = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const onClosedRef = useRef(onClosed);
  const focusRef = useRef(focusOnOpen);
  const startShownRef = useRef(startShown);

  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);

  // Opening, straight away as part of the tap that opened it (an iPhone only
  // brings up the keyboard for a text box focused during a tap).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !enabled) return;
    const scrollY = window.scrollY;
    const startShown = startShownRef.current;
    if (!dialog.open) dialog.showModal();
    active.current = true;
    closing.current = false;
    const target =
      (focusRef.current ? dialog.querySelector<HTMLElement>(focusRef.current) : null) ??
      document.getElementById(titleId);
    target?.focus({ preventScroll: true });
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => setShown(true));
    return () => {
      active.current = false;
      cancelAnimationFrame(frame);
      window.clearTimeout(closeTimer.current);
      root.style.overflow = overflow;
      if (dialog.open) dialog.close();
      if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(0, scrollY);
      setShown(startShown);
      setDrag(null);
    };
  }, [titleId, enabled]);

  // Fit the visible part of the screen (above the keyboard, if it's up).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const viewport = window.visualViewport;
    if (!dialog || !viewport || !enabled) return;
    const fit = () => {
      dialog.style.setProperty("--dialog-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--dialog-height", `${viewport.height}px`);
      dialog.toggleAttribute("data-keyboard", window.innerHeight - viewport.height > KEYBOARD_MIN);
    };
    fit();
    // iPhones only report the new size once the keyboard has finished
    // sliding, so while it moves (after a text box gets or loses the
    // cursor) keep fitting every frame. Otherwise the page shows between
    // the sheet and the keyboard for a moment.
    let frame = 0;
    let until = 0;
    const follow = () => {
      fit();
      frame = performance.now() < until ? requestAnimationFrame(follow) : 0;
    };
    const followKeyboard = () => {
      until = performance.now() + KEYBOARD_SLIDE_MS;
      if (!frame) frame = requestAnimationFrame(follow);
    };
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    dialog.addEventListener("focusin", followKeyboard);
    dialog.addEventListener("focusout", followKeyboard);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      dialog.removeEventListener("focusin", followKeyboard);
      dialog.removeEventListener("focusout", followKeyboard);
    };
  }, [enabled]);

  function close() {
    if (closing.current || !active.current) return;
    closing.current = true;
    // Put the keyboard away first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setShown(false);
    setDrag(null);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    closeTimer.current = window.setTimeout(() => {
      if (active.current) onClosedRef.current();
    }, reduced ? 0 : SLIDE_MS);
  }

  // Let go after dragging `distance` px down in `ms`: close, or spring back.
  function letGo(distance: number, ms: number) {
    const speed = distance / Math.max(1, ms);
    if (distance > CLOSE_DISTANCE || (distance > 20 && speed > CLOSE_SPEED)) close();
    else setDrag(null); // spring back
  }

  function startDrag(event: PointerEvent<HTMLElement>) {
    if (closing.current || !canDrag(event.target as Element)) return;
    dragStart.current = { y: event.clientY, time: event.timeStamp };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag(0);
  }
  function moveDrag(event: PointerEvent<HTMLElement>) {
    if (!dragStart.current) return;
    setDrag(Math.max(0, event.clientY - dragStart.current.y));
  }
  function endDrag(event: PointerEvent<HTMLElement>) {
    const start = dragStart.current;
    dragStart.current = null;
    if (!start) return;
    letGo(event.clientY - start.y, event.timeStamp - start.time);
  }

  // The latest letGo, for the touch listeners below.
  const letGoRef = useRef(letGo);
  useEffect(() => {
    letGoRef.current = letGo;
  });

  // Dragging down from the top of a scrolling part (`pullFrom`).
  useEffect(() => {
    const area = pullFrom?.current;
    if (!area || !enabled) return;
    let start: { x: number; y: number; time: number } | null = null;
    let pulling = false;
    let scroller: HTMLElement | null = null;
    const atTop = () => scroller !== null && scroller.scrollTop <= 0;

    function stop() {
      if (pulling) setDrag(null); // spring back
      start = null;
      pulling = false;
    }
    function onStart(event: TouchEvent) {
      stop();
      const target = event.target as Element | null;
      // Not from a dialog opened inside this one (a GIF picker or viewer):
      // its touches reach here too, but they're its own.
      if (target?.closest("dialog") !== dialogRef.current) return;
      scroller = target?.closest<HTMLElement>("[data-pull-scroll]") ?? null;
      if (closing.current || event.touches.length !== 1 || !atTop()) return;
      if ((window.visualViewport?.scale ?? 1) > 1.01) return; // zoomed in
      // Not while typing (the keyboard's up), so a search or a comment
      // being written isn't thrown away.
      if (dialogRef.current?.hasAttribute("data-keyboard")) return;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      // Nor from a part that says it has something to keep (the mix's
      // answering, once you've chosen a song or typed).
      if (target?.closest("[data-keep-open]")) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY, time: event.timeStamp };
    }
    function onMove(event: TouchEvent) {
      if (!start) return;
      if (event.touches.length !== 1) return stop(); // a pinch
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        // The first movement decides: straight down from the top drags.
        if (dy <= 0 || Math.abs(dx) > dy || !atTop() || !event.cancelable) {
          start = null;
          return;
        }
        pulling = true;
      }
      // Instead of the browser's own bounce.
      if (event.cancelable) event.preventDefault();
      setDrag(Math.max(0, dy));
    }
    function onEnd(event: TouchEvent) {
      const from = start;
      const was = pulling;
      start = null;
      pulling = false;
      const touch = event.changedTouches[0];
      if (!from || !was || !touch) return;
      letGoRef.current(touch.clientY - from.y, event.timeStamp - from.time);
    }

    area.addEventListener("touchstart", onStart, { passive: true });
    area.addEventListener("touchmove", onMove, { passive: false });
    area.addEventListener("touchend", onEnd);
    area.addEventListener("touchcancel", stop);
    return () => {
      area.removeEventListener("touchstart", onStart);
      area.removeEventListener("touchmove", onMove);
      area.removeEventListener("touchend", onEnd);
      area.removeEventListener("touchcancel", stop);
    };
  }, [pullFrom, enabled]);

  return {
    dialogRef,
    shown,
    dragging: drag !== null,
    // Where the panel sits: below the screen while hidden, else following a drag.
    offset: !shown ? "100%" : `${drag ?? 0}px`,
    close,
    dialogProps: {
      // Esc, or Android's back button: slide away rather than vanish. React
      // passes a dialog's "cancel" up to the dialogs it sits inside (the
      // browser doesn't), so only answer our own: Esc in a GIF picker or
      // viewer opened from this sheet closes just that.
      onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      },
      // If the browser closes it anyway, tidy up. Not when it was closed
      // here as it went, and not for a late "closed" from React setting it
      // up twice while developing (it's open again by then).
      onClose: () => {
        if (active.current && !closing.current && !dialogRef.current?.open) {
          closing.current = true;
          onClosedRef.current();
        }
      },
    },
    dragProps: {
      onPointerDown: startDrag,
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
    },
  };
}
