import type { CSSProperties } from "react";

// The New Year look (shown only with the `new-year:` variant, from the dates
// in FESTIVE_SEASONS): gold tinsel round the cards, streamers and confetti
// over their top edges, fireworks behind the page, and a party hat on the
// stereo. Like the Christmas pieces, they ignore taps, take no room, are
// hidden from screen readers and stay still for reduced motion.

// A small four-pointed sparkle, in a 10×10 box.
const SPARKLE = "M5 0L6.1 3.9L10 5L6.1 6.1L5 10L3.9 6.1L0 5L3.9 3.9Z";

// Where the tinsel's sparkles sit, as [left %, top %] round the edge.
const SPARKLES: [number, number][] = [
  [12, 0],
  [47, 0],
  [83, 0],
  [100, 30],
  [100, 74],
  [70, 100],
  [28, 100],
  [0, 62],
  [0, 18],
];

// Gold tinsel round a card, the stereo or a cover: a glinting dotted gold
// border just outside it, with sparkles twinkling along it. Put it inside an
// element that is `relative`.
export function Tinsel({
  radius = 22,
  className = "-inset-1",
  style,
}: {
  radius?: number; // the corner radius, in px (the card's plus the gap)
  className?: string; // where it sits, e.g. "-inset-1" for 4px outside
  style?: CSSProperties; // or where it sits, as a style (the stereo's body)
}) {
  return (
    <span
      aria-hidden="true"
      data-festive-tinsel
      className={`pointer-events-none absolute z-10 hidden border-[2.5px] border-dotted border-champagne shadow-[0_0_10px_-1px_var(--color-champagne-deep)] new-year:block ${className}`}
      style={{ borderRadius: radius, ...style }}
    >
      {SPARKLES.map(([left, top], index) => (
        <svg
          key={index}
          viewBox="0 0 10 10"
          className="absolute size-3 -translate-x-1/2 -translate-y-1/2 text-champagne drop-shadow-[0_0_3px_var(--color-champagne)] motion-safe:animate-twinkle"
          style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${-((index * 0.43) % 1.9).toFixed(2)}s` }}
        >
          <path d={SPARKLE} fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}

// Confetti scattered over the streamers: [left %, top px, colour, turn].
const CONFETTI: [number, number, string, number][] = [
  [6, 2, "bg-champagne", 20],
  [17, 12, "bg-lilac", -35],
  [29, 4, "bg-rose", 50],
  [41, 15, "bg-shimmer-sky", 10],
  [54, 3, "bg-champagne", -25],
  [63, 13, "bg-rose", 70],
  [75, 5, "bg-lilac", 15],
  [88, 14, "bg-champagne", -60],
  [95, 3, "bg-shimmer-sky", 35],
];

// Two streamers, gold and lilac, draped across the top edge of a card or a
// cover, with confetti caught in them. Put it inside an element that is
// `relative`. `flip` mirrors the drape, so neighbouring cards differ.
export function Streamers({ flip = false, className = "-top-2 inset-x-1 h-5" }: { flip?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-festive-streamers
      className={`pointer-events-none absolute z-20 hidden new-year:block ${className}`}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <svg viewBox="0 0 100 20" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <path
          d="M0 3C8 15 17 15 25 6S42 -1 50 7S67 16 75 7S92 0 100 4"
          fill="none"
          stroke="var(--color-champagne)"
          strokeWidth="2.5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M0 7C10 17 21 14 33 8S54 3 66 10S88 16 100 8"
          fill="none"
          stroke="var(--color-lilac)"
          strokeWidth="2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {CONFETTI.map(([left, top, colour, turn], index) => (
        <span
          key={index}
          className={`absolute block h-[3px] w-[6px] rounded-[1px] ${colour}`}
          style={{ left: `${left}%`, top, transform: `rotate(${turn}deg)` }}
        />
      ))}
    </span>
  );
}

// Fireworks bursting softly behind the page (between the background and the
// cards), one after another. Fixed positions and timings, so the server and
// the browser draw the same thing. Left out entirely for reduced motion.
const BURSTS = [
  { left: "18%", top: "14%", delay: 0 },
  { left: "78%", top: "10%", delay: 0.8 },
  { left: "52%", top: "30%", delay: 1.6 },
  { left: "12%", top: "46%", delay: 2.3 },
  { left: "86%", top: "52%", delay: 3 },
];
const SPARK_COLOURS = ["text-champagne", "text-lilac", "text-rose", "text-shimmer-sky"];
const SPARKS = Array.from({ length: 12 }, (_, index) => {
  const angle = (index * 30 * Math.PI) / 180;
  const reach = index % 2 ? 46 : 58;
  return { dx: `${Math.round(Math.cos(angle) * reach)}px`, dy: `${Math.round(Math.sin(angle) * reach)}px` };
});

export function Fireworks() {
  return (
    <div
      aria-hidden="true"
      data-festive-fireworks
      className="pointer-events-none fixed inset-0 -z-10 hidden overflow-hidden opacity-70 new-year:motion-safe:block"
    >
      {BURSTS.map((burst, index) => (
        <span key={index} className="absolute block size-0" style={{ left: burst.left, top: burst.top }}>
          {SPARKS.map((spark, sparkIndex) => (
            <span
              key={sparkIndex}
              className={`absolute -top-[2px] -left-[2px] block size-1 rounded-full bg-current shadow-[0_0_6px_1px_currentColor] motion-safe:animate-firework ${SPARK_COLOURS[(index + sparkIndex) % SPARK_COLOURS.length]}`}
              style={{ "--dx": spark.dx, "--dy": spark.dy, animationDelay: `${burst.delay}s` } as CSSProperties}
            />
          ))}
        </span>
      ))}
    </div>
  );
}

// A striped party hat with a pompom, for the stereo's handle. Put it inside
// an element that is `relative`, positioned with `style`.
export function PartyHat({ style }: { style?: CSSProperties }) {
  return (
    <span
      aria-hidden="true"
      data-festive-party-hat
      className="pointer-events-none absolute z-20 hidden aspect-[40/52] drop-shadow-[0_3px_3px_rgba(0,0,0,0.45)] new-year:block"
      style={style}
    >
      <svg viewBox="0 0 40 52" className="block size-full">
        <defs>
          <clipPath id="radia-party-hat">
            <path d="M20 6L37 47H3Z" />
          </clipPath>
        </defs>
        <g clipPath="url(#radia-party-hat)">
          <path d="M20 6L37 47H3Z" fill="var(--color-lilac)" />
          {/* Gold and rose stripes running round the cone */}
          <path d="M0 22L40 14V20L0 28Z" fill="var(--color-champagne)" />
          <path d="M0 34L40 26V32L0 40Z" fill="var(--color-rose)" />
          <path d="M0 46L40 38V44L0 52Z" fill="var(--color-champagne)" />
        </g>
        <rect x="1" y="45" width="38" height="5" rx="2.5" fill="var(--color-champagne-deep)" />
        <circle cx="20" cy="5" r="4.5" fill="var(--color-champagne)" />
      </svg>
    </span>
  );
}
