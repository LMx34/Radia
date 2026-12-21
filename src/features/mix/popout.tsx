"use client";

import { useCallback, useId, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSlidingDialog } from "@/components/sliding-dialog";
import { MixBackContext, type StepBack } from "./back";

// The Midweek Mix pop-out, at /mix. It fills the whole screen in the mix's
// own colours, with no rounded edges and nothing of the page behind showing,
// so it looks like a page of its own (Lewis, 15 December 2026): a back arrow
// and "Midweek Mix" in handwriting at the top, and `children` (MixPanel)
// below. On a computer its contents sit in the middle, as narrow as the rest
// of Radia.
//
// - Opened from a page in Radia (Next.js intercepts /mix), it sits over that
//   page, which stays where it was. Closing goes Back to it.
// - Opened `direct`ly (a link, a refresh, the Home Screen app reopening on
//   it), it sits over the empty app, and closing goes to Home.
//
// The back arrow, Esc and Android's back button go back one layer (from the
// stories to the rack, see back.ts), and from the rack close it. Swiping
// down closes it, sliding away over the dimmed page, like an Instagram story
// (Lewis, 15 December 2026): from its top part (marked data-drag-handle:
// the top bar, and the rack's and answering's pinned prompt, none of which
// ever scrolls), and anywhere in a scrolling part that's already at its very
// top as the finger goes down (see useSlidingDialog's `pullFrom`), so
// scrolling back up through a story's comments never closes it. While
// there's something to keep (a chosen song, a caption, a comment being
// written: data-keep-open), only the top bar closes it. It has no
// pull to refresh for that reason. The phone's back gesture closes it at
// once. While it's open, the page behind can't be scrolled or tapped, and it
// fits the part of the screen above the phone's keyboard.
// Whether a finger (or mouse) on `target` can start swiping the pop-out
// closed from its top part (data-drag-handle): the top bar, always, and the
// rack's and answering's pinned prompt card, except while a part below it
// says it has something to keep (data-keep-open: a song chosen or a caption
// typed in answering, a caption being edited on the rack), so swiping down
// never throws that away. Never from a button, link or text box. The
// scrolling parts are left to useSlidingDialog's `pullFrom`.
export function swipeClosesFrom(target: Element, topBar: Element | null, panel: Element | null): boolean {
  const handle = target.closest("[data-drag-handle]");
  if (!handle || target.closest("button, a, input, textarea")) return false;
  return handle === topBar || !panel?.querySelector("[data-keep-open]");
}

export function MixPopout({ children, direct = false }: { children: ReactNode; direct?: boolean }) {
  const router = useRouter();
  // Next.js keeps a pop-out slot as it was when moving to a page that has no
  // pop-out of its own, so it stays out of the way anywhere but /mix.
  const away = usePathname() !== "/mix";
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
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
    // The top part (see swipeClosesFrom).
    canDrag: (target) => swipeClosesFrom(target, topBarRef.current, panelRef.current),
    // And the top of its scrolling parts.
    pullFrom: panelRef,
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
        // A dialog inside the pop-out (the GIF picker or viewer) closes on
        // its own; React only passes its "cancel" up to here.
        if (event.target !== event.currentTarget) return;
        if (stepBackRef.current?.()) {
          event.preventDefault();
          return;
        }
        dialogProps.onCancel(event);
      }}
      className="group/popout fixed inset-x-0 top-[var(--dialog-top,0px)] m-0 h-[var(--dialog-height,100dvh)] max-h-none w-full max-w-none overflow-hidden supports-[overflow:clip]:overflow-clip border-0 bg-transparent p-0 text-text backdrop:bg-transparent"
    >
      {/* The page behind, dimmed: only seen while the pop-out slides in or
          away, or is being swiped down. */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 touch-none bg-black/60 transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
      />
      {/* The whole screen, under the status bar and down to the home bar's
          space (none while the keyboard is up). */}
      <div
        {...dragProps}
        data-part="mix-screen"
        className={`absolute inset-0 flex flex-col overflow-hidden bg-mix-bg pt-[env(safe-area-inset-top)] pb-[max(0px,calc(env(safe-area-inset-bottom)-0.75rem))] group-data-[keyboard]/popout:pb-0 motion-reduce:transition-none ${dragging ? "" : "transition-transform duration-300 ease-out"}`}
        style={{ transform: `translateY(${offset})` }}
      >
        <div ref={panelRef} className="relative mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col">
          <div ref={topBarRef} data-drag-handle className="grid shrink-0 cursor-grab touch-none grid-cols-[2.75rem_1fr_2.75rem] items-center px-2 pt-2 pb-2 select-none active:cursor-grabbing">
            <button
              type="button"
              onClick={back}
              aria-label="Back"
              className="grid size-11 place-items-center rounded-full text-text transition hover:bg-mix-card active:scale-90"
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
            <h2 id={titleId} tabIndex={-1} className="text-center font-marker text-[22px] leading-tight text-mix-accent outline-none">
              Midweek Mix
            </h2>
          </div>
          <MixBackContext value={setStepBack}>{children}</MixBackContext>
        </div>
      </div>
    </dialog>
  );
}
