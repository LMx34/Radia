"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";

// How far (px) a sheet must be dragged down, or how fast (px per ms), to close.
const CLOSE_DISTANCE = 90;
const CLOSE_SPEED = 0.6;
const SLIDE_MS = 280;
// The phone's keyboard counts as up when it hides more than this (px).
const KEYBOARD_MIN = 120;

// Lets anything inside a sheet close it (sliding away), such as "Cancel".
const CloseSheet = createContext<() => void>(() => {});
export function useCloseSheet(): () => void {
  return useContext(CloseSheet);
}

// A panel that slides up from the bottom of the screen over the page, like
// Instagram's: who liked a post, and its comments (`footer` stays pinned
// under the list, for the comment box).
//
// Show it by rendering it; it calls `onClose` once it has slid away. It
// closes when you swipe it down by its top edge, tap the dimmed page behind
// it, tap ✕, press Esc or use the back gesture, and leaves the page scrolled
// exactly where it was. While it's open, the page behind can't be scrolled
// or tapped.
//
// It always fits the part of the screen you can see, so with a phone's
// keyboard up it sits just above the keyboard. `focusOnOpen` (a selector,
// e.g. "textarea") puts the cursor there as it opens; when the sheet is
// opened by a tap, that brings the keyboard up straight away.
export function BottomSheet({
  title,
  onClose,
  children,
  footer,
  tall = false,
  focusOnOpen,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  tall?: boolean; // a fixed height (most of the screen), rather than fitting its contents
  focusOnOpen?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Opening with the keyboard, the keyboard itself is the movement, so the
  // sheet appears in place rather than sliding up.
  const [shown, setShown] = useState(Boolean(focusOnOpen));
  const [drag, setDrag] = useState<number | null>(null); // px dragged down, while dragging
  const dragStart = useRef<{ y: number; time: number } | null>(null);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  const focusRef = useRef(focusOnOpen);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Opening, straight away as part of the tap that opened it (an iPhone only
  // brings up the keyboard for a text box focused during a tap).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const scrollY = window.scrollY;
    if (!dialog.open) dialog.showModal();
    const target =
      (focusRef.current ? dialog.querySelector<HTMLElement>(focusRef.current) : null) ??
      document.getElementById(titleId);
    target?.focus({ preventScroll: true });
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => setShown(true));
    return () => {
      cancelAnimationFrame(frame);
      root.style.overflow = overflow;
      if (dialog.open) dialog.close();
      // Back exactly where you were (a phone's keyboard can nudge the page).
      if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(0, scrollY);
    };
  }, [titleId]);

  // Fit the visible part of the screen (above the keyboard, if it's up).
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const viewport = window.visualViewport;
    if (!dialog || !viewport) return;
    const fit = () => {
      dialog.style.setProperty("--sheet-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--sheet-height", `${viewport.height}px`);
      dialog.toggleAttribute("data-keyboard", window.innerHeight - viewport.height > KEYBOARD_MIN);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);

  function close() {
    if (closing.current) return;
    closing.current = true;
    // Put the keyboard away first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setShown(false);
    setDrag(null);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => onCloseRef.current(), reduced ? 0 : SLIDE_MS);
  }

  // Dragging the top edge (the handle and title) down.
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (closing.current || (event.target as Element).closest("button")) return;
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
      className="group/sheet fixed inset-x-0 top-[var(--sheet-top,0px)] m-0 h-[var(--sheet-height,100dvh)] max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-text backdrop:bg-transparent"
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
        className={`absolute inset-x-0 bottom-0 mx-auto flex w-full max-w-md flex-col rounded-t-[24px] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl shadow-black/60 group-data-[keyboard]/sheet:pb-0 motion-reduce:transition-none ${tall ? "h-[min(75svh,calc(100%-1.5rem))]" : "max-h-[min(85svh,calc(100%-1.5rem))]"} ${drag === null ? "transition-transform duration-300 ease-out" : ""}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <div
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative shrink-0 cursor-grab touch-none px-12 pt-2.5 pb-2.5 select-none active:cursor-grabbing"
        >
          <div aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-line-strong" />
          <h2 id={titleId} tabIndex={-1} className="mt-2 text-center font-semibold outline-none">
            {title}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            data-sheet-close
            className="absolute top-1.5 right-1.5 grid size-11 place-items-center rounded-full text-text-muted transition hover:bg-surface-raised hover:text-text active:scale-90"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <CloseSheet value={close}>
          <div
            data-sheet-body
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-divider px-4 pt-2 pb-4"
          >
            {children}
          </div>
          {footer && <div className="shrink-0 border-t border-divider bg-nav px-3 py-2.5">{footer}</div>}
        </CloseSheet>
      </div>
    </dialog>
  );
}
