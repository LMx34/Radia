"use client";

import { createContext, useContext, useId, useLayoutEffect, useRef, type ReactNode } from "react";

const TitleId = createContext<string | undefined>(undefined);

// A window in the middle of the screen, over the page, such as "Meet the
// golden record". Show it by rendering it, with a PopUpTitle inside. Esc and
// the phone's back gesture call `onClose`; its own buttons call whatever they
// like, and whoever shows it then takes it away.
export function PopUp({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const showing = useRef(false);

  // As a "modal" window, so the page behind can't be tapped or scrolled. It
  // starts on its title, so screen readers start there too. A layout effect, as
  // sheets use, so that when its button opens one, this unlocks the page's
  // scrolling before the sheet locks it (or it would stay locked afterwards).
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    showing.current = true;
    document.getElementById(titleId)?.focus({ preventScroll: true });
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      showing.current = false;
      root.style.overflow = overflow;
      if (element.open) element.close();
    };
  }, [titleId]);

  // Once, however it's closed.
  function close() {
    if (!showing.current) return;
    showing.current = false;
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      data-pop-up
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // If the browser closes it whatever the page says, it counts the same.
      onClose={() => {
        if (!dialog.current?.open) close();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2.5rem)] max-w-[22rem] overflow-y-auto overscroll-contain rounded-[24px] border border-line bg-surface px-5 pt-7 pb-4 text-text shadow-2xl shadow-black/60 backdrop:bg-black/70 motion-safe:animate-rise-in"
    >
      <TitleId value={titleId}>{children}</TitleId>
    </dialog>
  );
}

export function PopUpTitle({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <h2
      id={useContext(TitleId)}
      tabIndex={-1}
      className={`${className} text-center text-2xl font-semibold tracking-[-0.3px] text-balance outline-none`}
    >
      {children}
    </h2>
  );
}
