"use client";

import { createContext, useContext, useId, type ReactNode } from "react";
import { useSlidingDialog } from "@/components/sliding-dialog";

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
// keyboard up it sits just above the keyboard, and its top never goes
// under the phone's status bar. `focusOnOpen` (a selector,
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
  const { dialogRef, shown, dragging, offset, close, dialogProps, dragProps } = useSlidingDialog({
    titleId,
    onClosed: onClose,
    focusOnOpen,
    // Opening with the keyboard, the keyboard itself is the movement, so the
    // sheet appears in place rather than sliding up.
    startShown: Boolean(focusOnOpen),
    // By its top edge (the handle and title), but not from ✕.
    canDrag: (target) => !target.closest("button"),
  });

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-sheet
      {...dialogProps}
      // Clipped, never scrollable: opening it focuses something in the panel
      // while it's still below the screen, and an iPhone would scroll the
      // dialog to show it, carrying the sheet and the dimming up the screen
      // (December 2026). Older iPhones without `clip` keep `hidden`. With the
      // keyboard up nothing is clipped, so the sheet carries on behind it.
      className="group/sheet fixed inset-x-0 top-[var(--dialog-top,0px)] m-0 h-[var(--dialog-height,100dvh)] max-h-none w-full max-w-none overflow-hidden supports-[overflow:clip]:overflow-clip border-0 bg-transparent p-0 text-text backdrop:bg-transparent data-[keyboard]:overflow-visible"
    >
      {/* The dimmed page behind: tapping it closes the sheet. It covers the
          whole screen, beyond the part the sheet fits, so the page never
          shows undimmed around or behind a phone's keyboard. */}
      <div
        aria-hidden="true"
        data-sheet-backdrop
        onClick={close}
        className={`fixed inset-x-0 -top-[100lvh] -bottom-[100lvh] touch-none bg-black/60 transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
      />
      <div
        data-sheet-panel
        className={`absolute inset-x-0 bottom-0 mx-auto flex w-full max-w-md flex-col rounded-t-[24px] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl shadow-black/60 group-data-[keyboard]/sheet:pb-0 motion-reduce:transition-none ${tall ? "h-[min(75svh,calc(100%-max(1.5rem,env(safe-area-inset-top))))]" : "max-h-[min(85svh,calc(100%-max(1.5rem,env(safe-area-inset-top))))]"} ${dragging ? "" : "transition-transform duration-300 ease-out"}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <div
          {...dragProps}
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
        {/* With the keyboard up, the sheet's colour carries on behind it
            (an iPhone's keyboard is see-through, with rounded corners). */}
        <div
          aria-hidden="true"
          data-sheet-below
          className={`pointer-events-none absolute inset-x-0 top-full hidden h-[100lvh] group-data-[keyboard]/sheet:block ${footer ? "bg-nav" : "bg-surface"}`}
        />
      </div>
    </dialog>
  );
}
