import Image from "next/image";
import { Avatar } from "@/components/avatar";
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

// A plain CD with no label, for the player, where the sleeve beside it shows
// the cover: a shiny silver face with faint rings and a diagonal shine, a
// black hub round the middle, a see-through plastic ring and the hole. Like
// Disc, it fills the box it's put in.
const PLAIN_FACE =
  "conic-gradient(from 30deg, var(--color-silver-light), var(--color-silver-dark), var(--color-silver-light), var(--color-silver-dark), var(--color-silver-light))";

// `hole` is the colour of what's behind it (the pop-out's surface, unless
// it's drawn straight on the page).
export function PlainDisc({ className = "", hole = "bg-surface" }: { className?: string; hole?: string }) {
  return (
    <span
      data-part="plain-disc"
      aria-hidden="true"
      className={`relative block aspect-square overflow-hidden rounded-full shadow-lg shadow-black/50 ${className}`}
      style={{ backgroundImage: PLAIN_FACE }}
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{ backgroundImage: "repeating-radial-gradient(circle at center, rgb(255 255 255 / 0.1) 0 1px, transparent 1px 3px)" }}
      />
      <span
        className="absolute inset-0 rounded-full"
        style={{ backgroundImage: "linear-gradient(135deg, transparent 30%, rgb(255 255 255 / 0.55) 47%, transparent 62%)" }}
      />
      {/* The black hub, the plastic ring and the hole. */}
      <span
        className="absolute top-1/2 left-1/2 size-[36%] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          backgroundImage: "radial-gradient(circle at 35% 30%, var(--color-line-strong), var(--color-bg) 70%)",
          boxShadow: "0 0 0 1px rgb(255 255 255 / 0.35), inset 0 0 0 1px rgb(255 255 255 / 0.12)",
        }}
      />
      <span
        className="absolute top-1/2 left-1/2 size-[20%] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          backgroundColor: "color-mix(in srgb, var(--color-silver-light) 28%, transparent)",
          boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.45)",
        }}
      />
      <span
        className={`absolute top-1/2 left-1/2 size-[9%] -translate-x-1/2 -translate-y-1/2 rounded-full ${hole}`}
        style={{ boxShadow: "0 0 0 1px rgb(255 255 255 / 0.5)" }}
      />
    </span>
  );
}

// A small CD for the Feed's story bar (66px): the rainbow shimmer (an answer
// you haven't viewed), silver (viewed) or rose-gold (yours), with faint
// rings and a soft shine, and the person's photo as the label in the middle,
// set off by a thin ring of the page's colour.
export function FaceDisc({ name, photo, rim }: { name: string; photo: string | null; rim: Rim }) {
  return (
    <span
      data-part="face-disc"
      data-rim={rim}
      aria-hidden="true"
      className="relative grid size-[66px] shrink-0 place-items-center rounded-full shadow-md shadow-black/40"
      style={{ backgroundImage: RIMS[rim] }}
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{ backgroundImage: "repeating-radial-gradient(circle at center, rgb(255 255 255 / 0.12) 0 1px, transparent 1px 3px)" }}
      />
      <span
        className="absolute inset-0 rounded-full"
        style={{ backgroundImage: "linear-gradient(135deg, transparent 30%, rgb(255 255 255 / 0.5) 47%, transparent 62%)" }}
      />
      <span className="relative rounded-full bg-bg p-0.5">
        <Avatar name={name} photo={photo} size="story" own={rim === "mine"} />
      </span>
    </span>
  );
}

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
