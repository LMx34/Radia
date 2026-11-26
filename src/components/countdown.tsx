"use client";

import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const SECOND = 1000;

// The live countdown inside the stereo's oval.
// `target` is the next reveal. `serverNow` is the server's clock when the page
// was made, so the first frame matches the page the server sent; after that it
// follows this device's clock, ticking every second.
export function Countdown({ target, serverNow }: { target: number; serverNow: number }) {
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

  return <CountdownFace secondsLeft={secondsLeft} />;
}

function useNow(initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      timer = setTimeout(tick, SECOND - (time % SECOND)); // line up with each new second
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, []);
  return now;
}

// The lettering in the oval: COUNT, the time left, DOWN. Without
// `secondsLeft` it shows dashes, for while the page is loading.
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

  return (
    <span
      aria-hidden="true"
      className="flex size-full flex-col items-center justify-center text-ink select-none"
    >
      <span className="pl-[0.25em] text-[3.8cqw] leading-none font-black tracking-[0.25em]">
        COUNT
      </span>
      <span className="my-[1.6cqw] flex items-start font-mono font-bold text-signal">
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
              <span className="text-[8.2cqw] leading-none tabular-nums">{unit.value}</span>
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

function pad(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}
