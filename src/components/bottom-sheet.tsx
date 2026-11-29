"use client";

import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";

// How far (px) a sheet must be dragged down, or how fast (px per ms), to close.
const CLOSE_DISTANCE = 90;
const CLOSE_SPEED = 0.6;
const SLIDE_MS = 280;

// A panel that slides up from the bottom of the screen over the page, like
// Instagram's. Used for who liked a post (and built to hold comments too:
// `footer` stays pinned under the list, e.g. for a comment box).
//
// Show it by rendering it; it calls `onClose` once it has slid away. It
// closes when you swipe it down by its handle, tap the dimmed page behind it,
// press Esc or use the back gesture. While it's open, the page behind can't
// be scrolled or tapped, and the sheet's own list scrolls if it's long.
export function BottomSheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(false); // slid up into view
  const [drag, setDrag] = useState<number | null>(null); // px dragged down, while dragging
  const dragStart = useRef<{ y: number; time: number } | null>(null);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Start at the title, rather than the first link (which would scroll to it).
    document.getElementById(titleId)?.focus({ preventScroll: true });
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => setShown(true));
    return () => {
      cancelAnimationFrame(frame);
      root.style.overflow = overflow;
      if (dialog.open) dialog.close();
    };
  }, [titleId]);

  function close() {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    setDrag(null);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => onCloseRef.current(), reduced ? 0 : SLIDE_MS);
  }

  // Dragging the handle (or the title) down.
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (closing.current) return;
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

  const offset = !shown ? "100%" : `${drag ?? 0}px`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-sheet
      // Esc, or Android's back gesture: slide away rather than vanish.
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // If the browser closes it anyway, tidy up. (The check on `open` skips
      // a late "closed" from React setting it up twice while developing.)
      onClose={() => {
        if (!closing.current && !dialogRef.current?.open) {
          closing.current = true;
          onCloseRef.current();
        }
      }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 text-white backdrop:bg-transparent"
    >
      {/* The dimmed page behind: tapping it closes the sheet. */}
      <div
        aria-hidden="true"
        data-sheet-backdrop
        onClick={close}
        className={`absolute inset-0 touch-none bg-black/60 transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
      />
      <div
        data-sheet-panel
        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-3xl border-t border-lilac/15 bg-plum pb-[env(safe-area-inset-bottom)] shadow-2xl shadow-black/60 motion-reduce:transition-none ${drag === null ? "transition-transform duration-300 ease-out" : ""}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <div
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="shrink-0 cursor-grab touch-none px-4 pt-2.5 pb-2 select-none active:cursor-grabbing"
        >
          <div aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-lilac/30" />
          <h2 id={titleId} tabIndex={-1} className="mt-2.5 text-center font-semibold outline-none">
            {title}
          </h2>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-lilac/10 px-4 pt-2 pb-4">
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-lilac/10 px-4 py-3">{footer}</div>}
        <button type="button" onClick={close} className="sr-only">
          Close
        </button>
      </div>
    </dialog>
  );
}
