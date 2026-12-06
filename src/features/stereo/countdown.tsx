"use client";

import { Fragment, useEffect, useId, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { REVEAL_SCHEDULE } from "@/config";
import { isCelebrating, useNow } from "@/features/reveal/clock";
import { describeDaysLeft } from "@/features/reveal/weekly-time";
import { OVAL, PANEL, PRINTING, ROSE } from "@/features/stereo/parts";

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
      <GlowFilter id={glow} size={DIGITS.size} opacity={0.8} />
      <Printing y={204}>COUNT</Printing>
      <text
        x={CENTRE.x}
        y={236}
        fontSize={17}
        letterSpacing={2}
        textAnchor="middle"
        fill={ROSE}
        className="font-mono"
      >
        {(known && days ? days : "- days").toUpperCase()}
      </text>
      <g fontSize={DIGITS.size} className="font-mono">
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
      <Printing y={322}>DOWN</Printing>
    </Display>
  );
}

// The oval at the moment of the reveal.
function CelebrationFace() {
  const glow = useGlowId();
  return (
    <Display>
      <GlowFilter id={glow} size={48} opacity={0.6} />
      <Printing y={204}>THE PICKS</Printing>
      <g fontSize={48} className="[transform-box:fill-box] [transform-origin:center] motion-safe:animate-celebrate">
        <text x={CENTRE.x} y={287} textAnchor="middle" fill={ROSE} filter={`url(#${glow})`} className="font-mono">
          ARE IN!
        </text>
      </g>
      <Printing y={322}>♪ ♫ ♪</Printing>
    </Display>
  );
}

// The display is drawn in the front panel's units, so the numbers match
// docs/design/stereo-option-d.svg: the box is the oval's rose-gold rim, and
// the smoked glass (118 by 76) sits around its centre.
const CENTRE = { x: OVAL.cx - PANEL.x, y: OVAL.cy - PANEL.y };
const VIEW_BOX = `${CENTRE.x - OVAL.rx} ${CENTRE.y - OVAL.ry} ${OVAL.rx * 2} ${OVAL.ry * 2}`;
// The big digits: eight characters ("04:17:52"), each squeezed into a 25.5
// unit cell, so 204 units across and 58 tall.
const DIGITS = { x: 150, y: 292, size: 58, cell: 25.5 };

function Display({ children }: { children: ReactNode }) {
  return (
    <svg viewBox={VIEW_BOX} className="block size-full select-none" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

// Big digits starting at the given cell (0 to 7), in the group's font size.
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
      x={DIGITS.x + cell * DIGITS.cell}
      y={DIGITS.y}
      textLength={text.length * DIGITS.cell}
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
      fontSize={9}
      letterSpacing={5}
      textAnchor="middle"
      fill={PRINTING}
      className="font-stereo"
    >
      {children}
    </text>
  );
}

function pad(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}
