import Image from "next/image";
import type { RackCd } from "./rack";

// A CD in the rack and the player: the album art cropped to a circle as its
// label, a small centre hole, and a rim in the colour of its state. It fills
// the box it's put in (everything is in percentages), so the rack's small
// ones and the player's big one are the same drawing.
//
// - "mine": rose-gold (it holds your own answer);
// - "new": the rainbow shimmer (an answer you haven't viewed);
// - "viewed": silver.

type Rim = RackCd["state"];

// The colour names are written out in full (not built from pieces), so
// Tailwind sees each one and includes it in the page's styles.
const SHIMMER = [
  "var(--color-shimmer-pink)",
  "var(--color-shimmer-lilac)",
  "var(--color-shimmer-sky)",
  "var(--color-shimmer-butter)",
  "var(--color-shimmer-pink)",
  "var(--color-shimmer-lilac)",
  "var(--color-shimmer-sky)",
  "var(--color-shimmer-butter)",
  "var(--color-shimmer-pink)",
];

const RIMS: Record<Rim, string> = {
  mine: "conic-gradient(from 30deg, var(--color-rose-gold-light), var(--color-rose-gold-dark), var(--color-rose-gold-light), var(--color-rose-gold-dark), var(--color-rose-gold-light))",
  new: `conic-gradient(from 30deg, ${SHIMMER.join(", ")})`,
  viewed:
    "conic-gradient(from 30deg, var(--color-silver-light), var(--color-silver-dark), var(--color-silver-light), var(--color-silver-dark), var(--color-silver-light))",
};

export function Disc({ art, rim, className = "" }: { art: string | null; rim: Rim; className?: string }) {
  return (
    <span
      data-part="disc"
      aria-hidden="true"
      className={`relative block aspect-square rounded-full p-[4.5%] shadow-md shadow-black/40 ${className}`}
      style={{ backgroundImage: RIMS[rim] }}
    >
      <span className="relative block size-full overflow-hidden rounded-full bg-surface-raised">
        {art && <Image src={art} alt="" fill sizes="280px" unoptimized className="object-cover" />}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            backgroundImage: "linear-gradient(135deg, transparent 35%, rgb(255 255 255 / 0.22) 48%, transparent 60%)",
          }}
        />
        {/* The hole, with a thin silver edge: the panel shows through. */}
        <span
          className="absolute top-1/2 left-1/2 size-[17%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface"
          style={{ boxShadow: "0 0 0 2px var(--color-silver-light), inset 0 0 0 1px rgb(0 0 0 / 0.35)" }}
        />
      </span>
    </span>
  );
}
