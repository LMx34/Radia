"use client";

import { useCallback, useId, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { useSlidingDialog } from "@/components/sliding-dialog";
import { MixBackContext, type StepBack } from "./back";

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
// The back arrow, Esc and Android's back button go back one layer (from the
// stories to the rack, see back.ts), and from the rack close it. Tapping the
// dimmed page or swiping down on its top part (the top bar and the pinned
// prompt, marked data-drag-handle) always closes it, sliding away first; the
// phone's back gesture closes it at once. Pulling down in its scrolling part
// refreshes it. While it's open, the page behind can't be scrolled or tapped,
// and it fits the part of the screen above the phone's keyboard.
export function MixPopout({ children, direct = false }: { children: ReactNode; direct?: boolean }) {
  const router = useRouter();
  // Next.js keeps a pop-out slot as it was when moving to a page that has no
  // pop-out of its own, so it stays out of the way anywhere but /mix.
  const away = usePathname() !== "/mix";
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // What's open inside (the stories) can step back a layer before the
  // pop-out itself closes: see back.ts.
  const stepBackRef = useRef<StepBack | null>(null);
  const setStepBack = useCallback((stepBack: StepBack | null) => {
    stepBackRef.current = stepBack;
  }, []);
  const { dialogRef, shown, dragging, offset, close, dialogProps, dragProps } = useSlidingDialog({
    titleId,
    // Its clean-up runs when the back gesture takes the page back (or Next
    // hides it), so nothing is left locked behind, and a close still sliding
    // never goes back a second time.
    enabled: !away,
    onClosed: () => (direct ? router.replace("/") : router.back()),
    // The top part (not a button or link in it).
    canDrag: (target) => Boolean(target.closest("[data-drag-handle]")) && !target.closest("button, a, input, textarea"),
  });

  if (away) return null;

  // The back arrow, Esc and Android's back button go back one layer:
  // stories to the rack, and the rack to the page underneath.
  function back() {
    if (stepBackRef.current?.()) return;
    close();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-mix-popout
      {...dialogProps}
      onCancel={(event) => {
        if (stepBackRef.current?.()) {
          event.preventDefault();
          return;
        }
        dialogProps.onCancel(event);
      }}
      className="group/popout fixed inset-x-0 top-[var(--dialog-top,0px)] m-0 h-[var(--dialog-height,100dvh)] max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-text backdrop:bg-transparent"
    >
      {/* The dimmed page behind: tapping it closes the pop-out. */}
      <div
        aria-hidden="true"
        onClick={close}
        className={`absolute inset-0 touch-none bg-black/60 transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
      />
      <div
        ref={panelRef}
        {...dragProps}
        className={`absolute inset-x-2 top-[max(3.5rem,calc(env(safe-area-inset-top)+0.5rem))] bottom-2 mx-auto flex max-w-[27rem] flex-col overflow-hidden rounded-[24px] border border-line bg-surface pb-[max(0px,calc(env(safe-area-inset-bottom)-0.5rem))] shadow-2xl shadow-black/60 group-data-[keyboard]/popout:pb-0 motion-reduce:transition-none ${dragging ? "" : "transition-transform duration-300 ease-out"}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <PullToRefresh within={panelRef} />
        <div data-drag-handle className="grid shrink-0 cursor-grab touch-none grid-cols-[2.75rem_1fr_2.75rem] items-center px-2 pt-2 pb-2 select-none active:cursor-grabbing">
          <button
            type="button"
            onClick={back}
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
        <MixBackContext value={setStepBack}>{children}</MixBackContext>
      </div>
    </dialog>
  );
}
