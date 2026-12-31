"use client";

import { useEffect, useRef, type ReactNode } from "react";

// The full-screen window every part of the first-run setup and onboarding is
// shown in, on the "dusk sky", as on Home: "Radia" at the top left, `corner`
// at the top right, then the screen.
//
// It's a "modal" window, so the page behind can't be used or scrolled until
// it's gone. Esc, or the phone's back gesture, calls `onBack`. Each `screen`
// in it starts at the top, on its title (#setup-title), so screen readers
// start there too.
export function FullScreenWindow({
  kind,
  screen,
  corner,
  onBack,
  children,
}: {
  kind: string;
  screen?: string | number;
  corner?: ReactNode;
  onBack: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const showing = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    open(element);
    showing.current = true;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      showing.current = false;
      root.style.overflow = overflow;
      if (element.open) element.close();
    };
  }, []);

  // The browser would otherwise focus the first button, and may scroll to it.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.querySelector<HTMLElement>("#setup-title")?.focus({ preventScroll: true });
    element.scrollTop = 0;
  }, [screen]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="setup-title"
      data-setup-step={kind}
      data-keyboard-scroller
      onCancel={(event) => {
        if (event.cancelable === false) return; // it's closing anyway: see onClose
        event.preventDefault();
        onBack();
      }}
      // On a second Back with no tap in between, Chrome closes it whatever the
      // page says. It counts the same, so it's put back up, and goes for good
      // only if `onBack` takes it away.
      onClose={() => {
        const element = dialog.current;
        if (!element || element.open || !showing.current) return;
        open(element);
        onBack();
      }}
      className="fixed inset-0 m-0 h-dvh bg-bg bg-sky max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 p-0 text-text backdrop:bg-bg"
    >
      <div
        data-setup-panel
        className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] motion-safe:animate-rise-in"
      >
        <div className="flex items-center justify-between">
          <span aria-hidden="true" className="font-script text-[34px] leading-normal text-wordmark">
            Radia
          </span>
          {corner}
        </div>
        {children}
      </div>
    </dialog>
  );
}

function open(element: HTMLDialogElement) {
  try {
    if (!element.open) element.showModal();
  } catch {
    element.setAttribute("open", "");
  }
}

// "Skip" or "Not now", in the window's corner.
export function CornerButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-3 min-h-11 rounded-full px-3 text-sm font-medium text-text-muted underline-offset-4 transition hover:text-lilac-hover hover:underline"
    >
      {children}
    </button>
  );
}
