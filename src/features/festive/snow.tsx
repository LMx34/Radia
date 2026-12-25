import type { CSSProperties } from "react";

// Snow for the Christmas season (shown only with the `christmas:` variant).
// Both pieces ignore taps and take no room, so pages don't move or grow.

// Three different lumpy drift outlines, in a 100×26 box: y = 20 is the card's
// top edge, and a few drips hang up to 6 units over it.
const DRIFTS = [
  "M0 20V14C4 10 8 9 13 10C17 6 24 5 29 8C34 4 42 3 48 7C53 5 58 6 62 9C67 6 74 5 79 8C84 6 90 7 94 10C97 10 99 12 100 14V20H86C85 23 83 24 82 20H42C41 24 38 25 37 20H18C17 22 15 22 15 20Z",
  "M0 20V15C3 12 7 11 10 12C14 7 21 6 26 9C30 7 34 7 38 10C43 5 51 4 57 8C62 6 67 7 70 10C75 7 82 6 88 9C93 8 97 11 100 15V20H70C69 24 66 25 65 20H27C26 23 24 23 23 20Z",
  "M0 20V13C5 9 11 8 16 10C21 6 27 6 32 9C36 8 39 9 42 11C47 6 55 5 61 9C65 7 70 8 74 11C79 7 86 6 91 9C95 9 98 11 100 13V20H90C89 23 87 24 86 20H55C54 25 51 25 50 20H12C11 22 9 22 9 20Z",
];

// A drift of snow piled on top of a card, the stereo or a cover. Put it inside
// an element that is `relative`. `variant` picks one of three outlines, so
// neighbouring cards don't look stamped out.
export function SnowDrift({
  variant = 0,
  className = "-top-5 inset-x-2 h-[26px]",
  style,
}: {
  variant?: number;
  className?: string; // where it sits and how big, as Tailwind classes
  style?: CSSProperties; // or as a style (on the stereo)
}) {
  // The box stretches between its sides (an <svg> on its own wouldn't), and
  // the drawing fills it.
  return (
    <span
      aria-hidden="true"
      data-festive-snow
      style={style}
      className={`pointer-events-none absolute z-20 hidden drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)] christmas:block ${className}`}
    >
      <svg focusable="false" viewBox="0 0 100 26" preserveAspectRatio="none" className="block size-full">
        <path d={DRIFTS[variant % DRIFTS.length]} fill="var(--color-snow)" />
        {/* A soft shade along the bottom, where the snow meets the card. */}
        <rect x="0" y="18" width="100" height="2" fill="var(--color-snow-shade)" opacity="0.7" />
      </svg>
    </span>
  );
}

// Gentle snowflakes drifting down behind the page (between the background and
// the cards). Fixed positions and timings, so the server and the browser
// draw the same thing. Left out entirely for reduced motion.
const FLAKES = Array.from({ length: 22 }, (_, index) => {
  // A simple spread that looks random but is the same every time.
  const step = (index * 37) % 100;
  return {
    left: `${(step + (index % 3) * 1.7) % 100}%`,
    size: 2 + ((index * 7) % 4), // 2–5px
    opacity: 0.35 + ((index * 13) % 45) / 100, // 0.35–0.8
    duration: 11 + ((index * 5) % 9), // 11–19s
    delay: -((index * 2.3) % 19), // already partway down when the page opens
    sway: `${(index % 2 ? 1 : -1) * (6 + ((index * 3) % 14))}px`,
  };
});

export function Snowfall() {
  return (
    <div
      aria-hidden="true"
      data-festive-snowfall
      className="pointer-events-none fixed inset-0 -z-10 hidden overflow-hidden christmas:motion-safe:block"
    >
      {FLAKES.map((flake, index) => (
        <span
          key={index}
          className="absolute -top-2 block rounded-full bg-snow motion-safe:animate-snowfall"
          style={
            {
              left: flake.left,
              width: flake.size,
              height: flake.size,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay.toFixed(1)}s`,
              "--sway": flake.sway,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
