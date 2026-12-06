"use client";

import { Fragment, useEffect, useId, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { REVEAL_SCHEDULE } from "@/config";
import { isCelebrating, useNow } from "@/features/reveal/clock";
import { describeDaysLeft } from "@/features/reveal/weekly-time";
import { PRINTING, ROSE } from "@/features/stereo/parts";
import { DIGITS_X, SPEAKER, STEREO, fontClass } from "@/features/stereo/sizes";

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
  return (
    <CountdownFace secondsLeft={secondsLeft} days={describeDaysLeft(now, target, REVEAL_SCHEDULE.timeZone)} />
  );
}

// The lettering on the oval's smoked-glass display, laid out as in
// docs/design/stereo-option-d.svg: COUNT, then the days on their own small
// line ("3 DAYS", "1 DAY" or "TODAY"), the hours, minutes and seconds in
// large rose digits with faint "88:88:88" ghost segments behind them, then
// DOWN. Without `secondsLeft` it shows dashes, for while the page is loading.
// Each number slides in when it changes, the colons blink, and in the last
// minute the digits glow brighter.
export function CountdownFace({ secondsLeft, days }: { secondsLeft?: number; days?: string }) {
  const known = secondsLeft !== undefined;
  const total = secondsLeft ?? 0;
  const units = [
    { label: "hrs", value: known ? pad((total % 86400) / 3600) : "--" },
    { label: "mins", value: known ? pad((total % 3600) / 60) : "--" },
    { label: "secs", value: known ? pad(total % 60) : "--" },
  ];
  const colonDim = known && total % 2 === 1;
  const lastMinute = known && total <= 60;
  const glow = useGlowId();

  return (
    <Display>
      <GlowFilter id={glow} size={STEREO.digits.size} opacity={0.8} />
      <Printing y={STEREO.labels.countY}>COUNT</Printing>
      <text
        x={CENTRE.x}
        y={STEREO.days.y}
        fontSize={STEREO.days.size}
        letterSpacing={STEREO.days.letterSpacing}
        textAnchor="middle"
        fill={ROSE}
        className={fontClass(STEREO.days.font)}
      >
        {(known && days ? days : "- days").toUpperCase()}
      </text>
      <g fontSize={STEREO.digits.size} className={fontClass(STEREO.digits.font)}>
        <Digits text="88:88:88" cell={0} fill={ROSE} opacity={0.08} />
        <g filter={lastMinute ? `url(#${glow})` : undefined}>
          {units.map((unit, index) => (
            <Fragment key={unit.label}>
              {index > 0 && (
                <g className={`transition-opacity duration-300 motion-reduce:opacity-100 ${colonDim ? "opacity-30" : ""}`}>
                  <GlowingDigits text=":" cell={index * 3 - 1} />
                </g>
              )}
              <g key={unit.value} className="motion-safe:animate-digit-in">
                <GlowingDigits text={unit.value} cell={index * 3} />
              </g>
            </Fragment>
          ))}
        </g>
      </g>
      <Printing y={STEREO.labels.downY}>DOWN</Printing>
    </Display>
  );
}

// The oval at the moment of the reveal.
function CelebrationFace() {
  const glow = useGlowId();
  const { size, y, font } = STEREO.celebration;
  return (
    <Display>
      <GlowFilter id={glow} size={size} opacity={0.6} />
      <Printing y={STEREO.labels.countY}>THE PICKS</Printing>
      <g fontSize={size} className="[transform-box:fill-box] [transform-origin:center] motion-safe:animate-celebrate">
        <text x={CENTRE.x} y={y} textAnchor="middle" fill={ROSE} filter={`url(#${glow})`} className={fontClass(font)}>
          ARE IN!
        </text>
      </g>
      <Printing y={STEREO.labels.downY}>♪ ♫ ♪</Printing>
    </Display>
  );
}

// The display is drawn in the front panel's units, so the numbers match
// docs/design/stereo-option-d.svg: the box is the oval's rose-gold rim, and
// the smoked glass sits around its middle. The sizes are in sizes.ts.
const CENTRE = SPEAKER.centre;
const { rx, ry } = SPEAKER.rim;
const VIEW_BOX = `${CENTRE.x - rx} ${CENTRE.y - ry} ${rx * 2} ${ry * 2}`;

function Display({ children }: { children: ReactNode }) {
  return (
    <svg viewBox={VIEW_BOX} className="block size-full select-none" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

// Big digits starting at the given cell (0 to 7), in the group's font size.
// Each character is squeezed into its own cell, so they line up in any font.
function Digits({
  text,
  cell,
  ...paint
}: {
  text: string;
  cell: number;
  fill: string;
  opacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
}) {
  return (
    <text
      x={DIGITS_X + cell * STEREO.digits.spacing}
      y={STEREO.digits.y}
      textLength={text.length * STEREO.digits.spacing}
      lengthAdjust="spacingAndGlyphs"
      {...paint}
    >
      {text}
    </text>
  );
}

// A unique id for a glow filter. React's own ids can contain characters
// (such as "«" or ":") that aren't safe inside url(#…), so only letters,
// digits, "-" and "_" are kept.
function useGlowId(): string {
  return `radia-glow-${useId().replace(/[^\w-]/g, "")}`;
}

// A rose glow around whatever uses it, as wide as 0.3 of the text's size.
// An SVG filter rather than CSS drop-shadow, which iPhone Safari doesn't
// draw on the parts inside an SVG.
function GlowFilter({ id, size, opacity }: { id: string; size: number; opacity: number }) {
  return (
    <defs>
      <filter id={id} x="-30%" y="-100%" width="160%" height="300%">
        <feGaussianBlur in="SourceAlpha" stdDeviation={(size * 0.3) / 2} result="blur" />
        <feFlood floodColor={ROSE} floodOpacity={opacity} />
        <feComposite in2="blur" operator="in" result="glow" />
        <feMerge>
          <feMergeNode in="glow" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  );
}

// Rose digits with a soft glow around them.
function GlowingDigits({ text, cell }: { text: string; cell: number }) {
  return (
    <>
      <Digits text={text} cell={cell} fill="none" stroke={ROSE} strokeWidth={4} strokeOpacity={0.2} />
      <Digits text={text} cell={cell} fill={ROSE} />
    </>
  );
}

// Small capitals printed on the stereo, like COUNT and DOWN.
function Printing({ y, children }: { y: number; children: string }) {
  return (
    <text
      x={CENTRE.x}
      y={y}
      fontSize={STEREO.labels.size}
      letterSpacing={STEREO.labels.letterSpacing}
      textAnchor="middle"
      fill={PRINTING}
      className={fontClass(STEREO.labels.font)}
    >
      {children}
    </text>
  );
}

function pad(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}
