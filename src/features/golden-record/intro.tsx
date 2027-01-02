"use client";

import { useId, type ReactNode } from "react";
import { CAPS_LABEL, PRIMARY_BUTTON } from "@/components/buttons";
import { PopUp, PopUpTitle } from "@/components/pop-up";
import { RecordIcon } from "./record-icon";

// "Meet the golden record": a window over the Feed, once per account, saying
// what it is. The button, Esc and the phone's back gesture all close it.
// `firstWeek` adds "New this week" above the title, and `next` is the button.
export function GoldenRecordIntro({
  firstWeek,
  next = "Show me the songs",
  onClose,
}: {
  firstWeek: boolean;
  next?: string;
  onClose: () => void;
}) {
  return (
    <PopUp onClose={onClose}>
      <BigRecord />
      {firstWeek && <p className={`mt-6 text-center ${CAPS_LABEL}`}>New this week</p>}
      <PopUpTitle className={firstWeek ? "mt-1.5" : "mt-6"}>Meet the Golden Record</PopUpTitle>
      <p className="mt-2 text-center text-balance text-text-2">
        Every week you get one Golden Record to give to your favourite song someone nominated.
      </p>
      <ul className="mt-5 flex flex-col gap-3.5 text-[15px] leading-snug">
        <Point icon={<RecordIcon gold={false} className="size-[22px]" />}>
          Tap the record under a song to nominate it. The post turns gold for you.
        </Point>
        <Point icon={<span className="text-sm font-semibold text-gold-light">3</span>}>
          Everyone sees how many Golden Records a song has, and the person who picked it is told it was you.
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
      <button type="button" onClick={onClose} className={`mt-6 w-full ${PRIMARY_BUTTON}`}>
        {next}
      </button>
    </PopUp>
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
