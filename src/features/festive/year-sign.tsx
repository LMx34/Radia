"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { FESTIVE_TIME_ZONE } from "@/config";

// A little sign with the new year on it (such as "2027"), hanging from the
// stereo's handle on two strings, for the New Year look only. The date comes
// from the browser's clock in Brisbane time, as pages are cached without a
// clock: the server draws an empty sign, and the year appears once loaded.
// It's read again whenever Radia comes back on screen, as a phone can resume
// the app across midnight without reloading it.
const onReturn = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
// The year being welcomed: next year from December on (so a preview on New
// Year's Eve already says 2027), otherwise this year (1 to 3 January).
const newYear = () => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: FESTIVE_TIME_ZONE, year: "numeric", month: "numeric" }).formatToParts(Date.now());
  let year = 0;
  let month = 0;
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    if (part.type === "month") month = Number(part.value);
  }
  return String(month === 12 ? year + 1 : year);
};

export function YearSign({ style }: { style?: CSSProperties }) {
  const year = useSyncExternalStore(onReturn, newYear, () => "");
  return (
    <span
      aria-hidden="true"
      data-festive-year-sign
      className="pointer-events-none absolute z-20 hidden flex-col items-center new-year:flex"
      style={style}
    >
      {/* The two strings, from the handle down to the sign's corners */}
      <svg viewBox="0 0 100 20" preserveAspectRatio="none" className="block h-[12%] w-[80%]">
        <path
          d="M10 0L0 20M90 0L100 20"
          stroke="var(--color-champagne)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="grid w-full flex-1 place-items-center rounded-md border-2 border-champagne bg-surface font-stereo text-[clamp(14px,6vw,26px)] leading-none tracking-[2px] text-champagne shadow-[0_0_12px_-2px_var(--color-champagne-deep)]">
        {year}
      </span>
    </span>
  );
}
