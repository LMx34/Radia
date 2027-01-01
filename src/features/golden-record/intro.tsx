"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { CAPS_LABEL, PRIMARY_BUTTON } from "@/components/buttons";
import { RecordIcon } from "./record-icon";

// "Meet the golden record": a window over the Feed, once per account, saying
// what it is. The button, Esc and the phone's back gesture all close it.
// `firstWeek` adds "New this week" above the title.
export function GoldenRecordIntro({ firstWeek, onClose }: { firstWeek: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const showing = useRef(false);

  // As a "modal" window, so the Feed behind can't be tapped or scrolled. It
  // starts on its title, so screen readers start there too.
  useEffect(() => {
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
      data-golden-intro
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
      <BigRecord />
      {firstWeek && <p className={`mt-6 text-center ${CAPS_LABEL}`}>New this week</p>}
      <h2
        id={titleId}
        tabIndex={-1}
        className={`${firstWeek ? "mt-1.5" : "mt-6"} text-center text-2xl font-semibold tracking-[-0.3px] text-balance outline-none`}
      >
        Meet the golden record
      </h2>
      <p className="mt-2 text-center text-balance text-text-2">
        Every week you get one to give, to your favourite of everyone’s songs.
      </p>
      <ul className="mt-5 flex flex-col gap-3.5 text-[15px] leading-snug">
        <Point icon={<RecordIcon gold={false} className="size-[22px]" />}>
          Tap the record under a song to give it yours. The post turns gold for you.
        </Point>
        <Point icon={<span className="text-sm font-semibold text-gold-light">3</span>}>
          Everyone sees how many a song has, and the person who picked it is told it was you.
        </Point>
        <Point
          icon={
            <svg
              viewBox="0 0 24 24"
              className="size-[21px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" />
            </svg>
          }
        >
          Change your mind any time before the next reveal.
        </Point>
      </ul>
      <button type="button" onClick={close} className={`mt-6 w-full ${PRIMARY_BUTTON}`}>
        Show me the songs
      </button>
    </dialog>
  );
}

function Point({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-raised">
        {icon}
      </span>
      <span>{children}</span>
    </li>
  );
}

const GROOVES = [88, 81, 74, 67, 60, 53, 46];

// The large gold record at the top.
function BigRecord() {
  const metal = useId();
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      className="mx-auto block size-[168px] max-h-[28dvh] drop-shadow-[0_0_26px_color-mix(in_srgb,var(--color-gold)_45%,transparent)]"
    >
      <defs>
        <linearGradient id={metal} x2="1" y2="1">
          <stop stopColor="var(--color-gold-light)" />
          <stop offset="0.35" stopColor="var(--color-gold)" />
          <stop offset="0.65" stopColor="var(--color-gold-deep)" />
          <stop offset="1" stopColor="var(--color-gold-light)" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill={`url(#${metal})`} />
      {GROOVES.map((r) => (
        <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="var(--color-on-gold)" strokeOpacity="0.35" strokeWidth="1.4" />
      ))}
      {/* Light catching it, either side. */}
      <path d="M100 100L40 24a96 96 0 0 1 38-18zM100 100l60 76a96 96 0 0 1-38 18z" fill="#fff" opacity="0.22" />
      <circle cx="100" cy="100" r="33" fill="var(--color-lilac-tint)" />
      <circle cx="100" cy="100" r="28" fill="none" stroke="var(--color-gold)" strokeWidth="1.2" />
      <circle cx="100" cy="100" r="5" fill="var(--color-gold-light)" />
    </svg>
  );
}
