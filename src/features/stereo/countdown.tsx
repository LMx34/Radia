"use client";

import { Fragment, useEffect } from "react";
import { useRouter } from "next/navigation";
import { isCelebrating, useNow } from "@/features/reveal/clock";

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

// The lettering on the oval's smoked-glass display: COUNT, the time left as
// rose digits (days:hours:minutes:seconds) with faint "8:88:88:88" ghost
// segments behind them, then DOWN. Without `secondsLeft` it shows dashes,
// for while the page is loading. Each number slides in when it changes, the
// colons blink, and in the last minute the digits glow brighter.
// Sizes are in cqw (hundredths of the stereo's width), so it scales with it;
// the digits are as wide as in the drawing (164 of its 640 units), inside
// the display.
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
    <span aria-hidden="true" className="flex size-full flex-col items-center justify-center select-none">
      <StereoPrinting>COUNT</StereoPrinting>
      <span className="relative my-[3.4cqw] font-mono text-[4.7cqw] leading-none text-rose">
        <span className="absolute inset-0 opacity-[0.08]">8:88:88:88</span>
        <span
          className={`relative flex transition-[filter] duration-500 [text-shadow:0_0_0.2em_rgb(240_138_162/0.45)] ${
            lastMinute ? "drop-shadow-[0_0_0.3em_rgba(240,138,162,0.8)]" : ""
          }`}
        >
          {units.map((unit, index) => (
            <Fragment key={unit.label}>
              {index > 0 && (
                <span
                  className={`transition-opacity duration-300 motion-reduce:opacity-100 ${colonDim ? "opacity-30" : ""}`}
                >
                  :
                </span>
              )}
              <span key={unit.value} className="tabular-nums motion-safe:animate-digit-in">
                {unit.value}
              </span>
            </Fragment>
          ))}
        </span>
      </span>
      <StereoPrinting>DOWN</StereoPrinting>
    </span>
  );
}

// The oval at the moment of the reveal.
function CelebrationFace() {
  return (
    <span aria-hidden="true" className="flex size-full flex-col items-center justify-center select-none">
      <StereoPrinting>THE PICKS</StereoPrinting>
      <span className="my-[2.6cqw] font-mono text-[6cqw] leading-none text-rose drop-shadow-[0_0_0.3em_rgba(240,138,162,0.6)] motion-safe:animate-celebrate">
        ARE IN!
      </span>
      <StereoPrinting>♪ ♫ ♪</StereoPrinting>
    </span>
  );
}

// Small capitals printed on the stereo, like COUNT and DOWN.
function StereoPrinting({ children }: { children: string }) {
  return (
    <span className="pl-[0.78cqw] font-stereo text-[1.72cqw] leading-none tracking-[0.78cqw] text-[#e8dfe9]">
      {children}
    </span>
  );
}

function pad(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}
