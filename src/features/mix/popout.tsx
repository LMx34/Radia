"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PullToRefresh } from "@/components/pull-to-refresh";

// How far (px) the pop-out must be dragged down, or how fast (px per ms), to
// close, as for the slide-up sheet.
const CLOSE_DISTANCE = 90;
const CLOSE_SPEED = 0.6;
const SLIDE_MS = 300;
// The phone's keyboard counts as up when it hides more than this (px).
const KEYBOARD_MIN = 120;

// The Midweek Mix pop-out, at /mix: a panel that nearly fills the screen over
// the dimmed page (about 56px shows above it, 8px at the sides and below),
// with rounded corners, a back arrow and "Midweek Mix" in handwriting at the
// top, and `children` (MixPanel) below.
//
// - Opened from a page in Radia (Next.js intercepts /mix), it sits over that
//   page, which stays where it was. Closing goes Back to it.
// - Opened `direct`ly (a link, a refresh, the Home Screen app reopening on
//   it), it sits over the empty app, and closing goes to Home.
//
// It closes with the back arrow, Esc, tapping the dimmed page, or swiping
// down on its top part (the top bar and the pinned prompt, marked
// data-drag-handle), sliding away first; the phone's back gesture closes it
// at once. Pulling down in its scrolling part refreshes it. While it's open,
// the page behind can't be scrolled or tapped, and it fits the part of the
// screen above the phone's keyboard.
export function MixPopout({ children, direct = false }: { children: ReactNode; direct?: boolean }) {
  const router = useRouter();
  // Next.js keeps a pop-out slot as it was when moving to a page that has no
  // pop-out of its own, so it stays out of the way anywhere but /mix.
  const away = usePathname() !== "/mix";
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState<number | null>(null); // px dragged down, while dragging
  const dragStart = useRef<{ y: number; time: number } | null>(null);
  const closing = useRef(false);
  const leaveRef = useRef(() => {});

  useEffect(() => {
    leaveRef.current = () => (direct ? router.replace("/") : router.back());
  }, [direct, router]);

  // Opening, over everything else on the screen. Its clean-up also runs when
  // the back gesture takes the page back (or Next hides it), so nothing is
  // left locked behind.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || away) return;
    if (!dialog.open) dialog.showModal();
    // Not the search box, so the keyboard stays down.
    document.getElementById(titleId)?.focus({ preventScroll: true });
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    closing.current = false;
    const frame = requestAnimationFrame(() => setShown(true));
    return () => {
      cancelAnimationFrame(frame);
      root.style.overflow = overflow;
      if (dialog.open) dialog.close();
      setShown(false);
      setDrag(null);
    };
  }, [titleId, away]);

  // Fit the visible part of the screen (above the keyboard, if it's up).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const viewport = window.visualViewport;
    if (!dialog || !viewport || away) return;
    const fit = () => {
      dialog.style.setProperty("--popout-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--popout-height", `${viewport.height}px`);
      dialog.toggleAttribute("data-keyboard", window.innerHeight - viewport.height > KEYBOARD_MIN);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [away]);

  function close() {
    if (closing.current) return;
    closing.current = true;
    // Put the keyboard away first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setShown(false);
    setDrag(null);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => leaveRef.current(), reduced ? 0 : SLIDE_MS);
  }

  // Dragging the top part down (not from a button or link in it).
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as Element;
    if (closing.current || !target.closest("[data-drag-handle]") || target.closest("button, a, input, textarea")) return;
    dragStart.current = { y: event.clientY, time: event.timeStamp };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag(0);
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    setDrag(Math.max(0, event.clientY - dragStart.current.y));
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart.current;
    dragStart.current = null;
    if (!start) return;
    const distance = event.clientY - start.y;
    const speed = distance / Math.max(1, event.timeStamp - start.time);
    if (distance > CLOSE_DISTANCE || (distance > 20 && speed > CLOSE_SPEED)) close();
    else setDrag(null); // spring back
  }

  if (away) return null;
  const offset = !shown ? "100%" : `${drag ?? 0}px`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-mix-popout
      // Esc, or Android's back button: slide away, then go back.
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="group/popout fixed inset-x-0 top-[var(--popout-top,0px)] m-0 h-[var(--popout-height,100dvh)] max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-text backdrop:bg-transparent"
    >
      {/* The dimmed page behind: tapping it closes the pop-out. */}
      <div
        aria-hidden="true"
        onClick={close}
        className={`absolute inset-0 touch-none bg-black/60 transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
      />
      <div
        ref={panelRef}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`absolute inset-x-2 top-[max(3.5rem,calc(env(safe-area-inset-top)+0.5rem))] bottom-2 mx-auto flex max-w-[27rem] flex-col overflow-hidden rounded-[24px] border border-line bg-surface pb-[max(0px,calc(env(safe-area-inset-bottom)-0.5rem))] shadow-2xl shadow-black/60 group-data-[keyboard]/popout:pb-0 motion-reduce:transition-none ${drag === null ? "transition-transform duration-300 ease-out" : ""}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <PullToRefresh within={panelRef} />
        <div data-drag-handle className="grid shrink-0 cursor-grab touch-none grid-cols-[2.75rem_1fr_2.75rem] items-center px-2 pt-2 pb-2 select-none active:cursor-grabbing">
          <button
            type="button"
            onClick={close}
            aria-label="Back"
            className="grid size-11 place-items-center rounded-full text-text transition hover:bg-surface-raised active:scale-90"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-[22px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <h2 id={titleId} tabIndex={-1} className="text-center font-marker text-[21px] leading-tight text-wordmark outline-none">
            Midweek Mix
          </h2>
        </div>
        {children}
      </div>
    </dialog>
  );
}
