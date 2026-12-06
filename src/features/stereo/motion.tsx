"use client";

import type { CSSProperties, ReactNode } from "react";
import { Burst } from "@/features/reveal/burst";
import { celebratedReveal, isCelebrating, useNow } from "@/features/reveal/clock";
import { StereoParts } from "@/features/stereo/parts";

const SECOND = 1000;

// The stereo once the reveal times are known: it moves the needle, knobs,
// "on air" light and speaker pulse with the clock, trembles in the last ten
// seconds, and bursts with confetti and music notes out of the speaker when
// the reveal arrives.
export function StereoMotion({
  next,
  previous,
  serverNow,
  onAir,
  className,
  style,
  ovalBox,
  children,
}: {
  next: number; // the next reveal
  previous: number; // the latest reveal (the start of this week)
  serverNow: number;
  onAir: boolean; // you've picked a song for the next reveal
  className: string;
  style: CSSProperties; // the stereo's size on screen
  ovalBox: CSSProperties; // where the speaker's oval sits, for the burst
  children: ReactNode;
}) {
  const now = useNow(serverNow);
  const secondsLeft = Math.max(0, Math.ceil((next - now) / SECOND));
  const celebrating = isCelebrating(now, next, previous);
  const weekDone = celebrating ? 1 : Math.min(1, Math.max(0, (now - previous) / (next - previous)));

  return (
    <div
      className={`${className} ${!celebrating && secondsLeft <= 10 ? "motion-safe:animate-stereo-shake" : ""}`}
      style={style}
    >
      {children}
      <StereoParts
        live={{
          weekDone,
          second: Math.floor(now / SECOND),
          minute: Math.floor(now / (60 * SECOND)),
          onAir,
          urgent: !celebrating && secondsLeft <= 60,
        }}
      />
      {celebrating && (
        <span className="pointer-events-none absolute" style={ovalBox}>
          <Burst key={celebratedReveal(now, next, previous)} />
        </span>
      )}
    </div>
  );
}
