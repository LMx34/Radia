"use client";

import { Fragment, useEffect } from "react";
import { useRouter } from "next/navigation";
import { isCelebrating, useNow } from "@/components/reveal-clock";

const SECOND = 1000;

// The live countdown inside the stereo's oval. `target` is the next reveal
// and `previous` the latest one. `serverNow` is the server's clock when the
// page was made, so the first frame matches the page the server sent; after
// that it follows this device's clock, ticking every second. At the reveal it
// shows "THE PICKS ARE IN!" for a few seconds, then counts down to the next.
export function Countdown({
  target,
  previous,
  serverNow,
}: {
  target: number;
  previous: number;
  serverNow: number;
}) {
  const now = useNow(serverNow);
  const router = useRouter();
  const secondsLeft = Math.max(0, Math.ceil((target - now) / SECOND));
  const revealed = secondsLeft === 0;

  // At the reveal, fetch the page again for the next reveal time. Keep asking
  // every few seconds in case this device's clock is ahead of the server's.
  useEffect(() => {
    if (!revealed) return;
    router.refresh();
    const retry = setInterval(() => router.refresh(), 5 * SECOND);
    return () => clearInterval(retry);
  }, [revealed, target, router]);

  if (isCelebrating(now, target, previous)) return <CelebrationFace />;
  return <CountdownFace secondsLeft={secondsLeft} />;
}

// The lettering in the oval: COUNT, the time left, DOWN. Without
// `secondsLeft` it shows dashes, for while the page is loading. Each number
// slides in when it changes, and in the last minute the numbers glow.
export function CountdownFace({ secondsLeft }: { secondsLeft?: number }) {
  const known = secondsLeft !== undefined;
  const total = secondsLeft ?? 0;
  const units = [
    { label: "days", value: known ? String(Math.floor(total / 86400)) : "-" },
    { label: "hrs", value: known ? pad((total % 86400) / 3600) : "--" },
    { label: "mins", value: known ? pad((total % 3600) / 60) : "--" },
    { label: "secs", value: known ? pad(total % 60) : "--" },
  ];
  const colonDim = known && total % 2 === 1;
  const lastMinute = known && total <= 60;

  return (
    <span
      aria-hidden="true"
      className="flex size-full flex-col items-center justify-center text-ink select-none"
    >
      <span className="pl-[0.25em] text-[3.8cqw] leading-none font-black tracking-[0.25em]">
        COUNT
      </span>
      <span
        className={`my-[1.6cqw] flex items-start font-mono font-bold text-signal transition-[filter] duration-500 ${
          lastMinute ? "drop-shadow-[0_0_0.35em_rgba(255,51,71,0.75)]" : ""
        }`}
      >
        {units.map((unit, index) => (
          <Fragment key={unit.label}>
            {index > 0 && (
              <span
                className={`-mx-[0.12em] text-[8.2cqw] leading-none transition-opacity duration-300 motion-reduce:opacity-100 ${colonDim ? "opacity-25" : ""}`}
              >
                :
              </span>
            )}
            <span className="flex flex-col items-center">
              <span
                key={unit.value}
                className="text-[8.2cqw] leading-none tabular-nums motion-safe:animate-digit-in"
              >
                {unit.value}
              </span>
              <span className="mt-[0.7cqw] font-sans text-[2.2cqw] font-bold tracking-wider text-ink/60 uppercase">
                {unit.label}
              </span>
            </span>
          </Fragment>
        ))}
      </span>
      <span className="pl-[0.25em] text-[3.8cqw] leading-none font-black tracking-[0.25em]">
        DOWN
      </span>
    </span>
  );
}

// The oval at the moment of the reveal.
function CelebrationFace() {
  return (
    <span
      aria-hidden="true"
      className="flex size-full flex-col items-center justify-center text-ink select-none"
    >
      <span className="pl-[0.25em] text-[3.8cqw] leading-none font-black tracking-[0.25em]">
        THE PICKS
      </span>
      <span className="my-[1.4cqw] font-mono text-[10.5cqw] leading-none font-black text-signal drop-shadow-[0_0_0.3em_rgba(255,51,71,0.6)] motion-safe:animate-celebrate">
        ARE IN!
      </span>
      <span className="text-[3.8cqw] leading-none font-black tracking-[0.4em]">♪ ♫ ♪</span>
    </span>
  );
}

function pad(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}
