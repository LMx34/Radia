import Link from "next/link";
import type { CSSProperties } from "react";
import { CD } from "./cd-sizes";
import type { MixState } from "./state";

// The Midweek Mix CD in Home's header, as a link to the mix. It's drawn to
// look like a real CD: a thin bright rim, faint rings, a soft diagonal shine,
// a silver band round the middle, a see-through plastic ring and a small
// centre hole cut right through (the page behind shows), with a strip of
// masking tape across it saying "Midweek Mix". Its top edge runs through the
// middle of the hole, so the hole's top half shows.
//
// Open (Tuesday to Friday): a rainbow shimmer, with a soft glow that pulses
// slowly (not for anyone who has asked for reduced motion, who keep a still
// glow). Closed: plain silver, with a slight shadow and nothing moving.
// Sizes are in cd-sizes.ts, and colours are tokens in globals.css.

const px = (value: number) => `${value}px`;

// The disc's face: the shimmer, or the same shape in silver.
const SHIMMER = "pink lilac sky butter pink lilac sky butter pink";
const FACE = {
  open: `conic-gradient(from 30deg, ${SHIMMER.split(" ").map((name) => `var(--color-shimmer-${name})`).join(", ")})`,
  closed: (() => {
    const light = "var(--color-silver-light)";
    const dark = "var(--color-silver-dark)";
    const mid = `color-mix(in oklab, ${light} 25%, ${dark})`;
    const pale = `color-mix(in oklab, ${light} 82%, ${dark})`;
    return `conic-gradient(from 30deg, ${[light, mid, pale, dark, light, mid, pale, dark, light].join(", ")})`;
  })(),
};

// Open: a still glow (the pulse runs over it). Closed: just a slight shadow.
const SHADOW = {
  open: "0 0 20px 4px color-mix(in srgb, var(--color-shimmer-lilac) 42%, transparent)",
  closed: "0 2px 6px rgb(0 0 0 / 0.45)",
};

// What's cut out of the face: the hole right through, and the plastic ring
// round it left see-through.
const holeRadius = CD.hole / 2;
const plasticRadius = CD.window / 2;
const CUT_OUT = `radial-gradient(circle at center, transparent ${px(holeRadius)}, rgb(0 0 0 / 0.42) ${px(holeRadius + 0.5)} ${px(plasticRadius)}, black ${px(plasticRadius + 0.5)})`;

// A circle of the given diameter, centred on the disc.
const centred = (diameter: number): CSSProperties => ({
  width: px(diameter),
  height: px(diameter),
  left: px((CD.size - diameter) / 2),
  top: px((CD.size - diameter) / 2),
});

// Torn ends: straight along its length, ragged where it was ripped off.
const TORN = [
  "2% 0", "30% 1%", "70% 0", "97.5% 1%",
  "100% 18%", "98% 34%", "100% 52%", "97.8% 70%", "99.6% 86%", "98.2% 100%",
  "70% 99%", "30% 100%", "1.5% 99%",
  "0 82%", "2.2% 64%", "0.3% 47%", "2% 30%", "0 14%",
].join(", ");

export function MixCd({ state }: { state: MixState }) {
  const open = state === "open";
  return (
    <Link
      href="/mix"
      aria-label={open ? "Midweek Mix, open now" : "Midweek Mix"}
      data-state={state}
      className={`relative block shrink-0 rounded-full transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lilac active:scale-95 motion-reduce:transition-none ${
        open ? "motion-safe:animate-mix-glow" : ""
      }`}
      style={{ width: px(CD.size), height: px(CD.size), boxShadow: SHADOW[state] }}
    >
      <CdDrawing state={state} />
    </Link>
  );
}

// The same CD as a picture, for the walkthrough.
export function MixCdPicture({ state }: { state: MixState }) {
  return (
    <span
      aria-hidden="true"
      className="relative block shrink-0 rounded-full"
      style={{ width: px(CD.size), height: px(CD.size), boxShadow: SHADOW[state] }}
    >
      <CdDrawing state={state} />
    </span>
  );
}

function CdDrawing({ state }: { state: MixState }) {
  return (
    <>
      {/* The face, with the hole and the plastic ring cut out of it. */}
      <span
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden rounded-full"
        style={{ backgroundImage: FACE[state], maskImage: CUT_OUT, WebkitMaskImage: CUT_OUT }}
      >
        <span
          data-part="rings"
          className="absolute inset-0 rounded-full"
          style={{ backgroundImage: "repeating-radial-gradient(circle at center, rgb(255 255 255 / 0.12) 0 1px, transparent 1px 3px)" }}
        />
        <span
          data-part="shine"
          className="absolute inset-0 rounded-full"
          style={{
            backgroundImage:
              "linear-gradient(135deg, transparent 32%, rgb(255 255 255 / 0.5) 48%, transparent 62%)",
          }}
        />
        <span
          data-part="band"
          className="absolute rounded-full"
          style={{
            ...centred(CD.band),
            backgroundImage:
              "linear-gradient(135deg, var(--color-silver-light), color-mix(in oklab, var(--color-silver-light) 70%, var(--color-silver-dark)))",
            boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.8)",
          }}
        />
        <span
          data-part="window"
          className="absolute rounded-full"
          style={{
            ...centred(CD.window),
            backgroundColor: "color-mix(in oklab, var(--color-silver-light) 30%, transparent)",
            boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.5)",
          }}
        />
      </span>
      {/* The edges drawn over the cut-outs, so they stay crisp. */}
      <span
        data-part="hole"
        aria-hidden="true"
        className="absolute rounded-full"
        style={{ ...centred(CD.hole), boxShadow: "0 0 0 1px rgb(255 255 255 / 0.45)" }}
      />
      <span
        data-part="rim"
        aria-hidden="true"
        className="absolute inset-0 rounded-full"
        style={{ boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.6), inset 0 0 0 3px rgb(0 0 0 / 0.14)" }}
      />
      {/* The tape, with a soft shadow under it. */}
      <span aria-hidden="true" className="absolute inset-0 drop-shadow-[0_1px_1px_rgb(0_0_0/0.35)]">
        <span
          data-part="tape"
          className="absolute flex items-center justify-center bg-tape"
          style={{
            width: px(CD.tape.width),
            height: px(CD.tape.height),
            left: px((CD.size - CD.tape.width) / 2),
            top: px(CD.tape.y - CD.tape.height / 2),
            transform: `rotate(${CD.tape.angle}deg)`,
            clipPath: `polygon(${TORN})`,
            backgroundImage: "linear-gradient(180deg, rgb(255 255 255 / 0.2), transparent 55%)",
          }}
        >
          <span className="font-marker leading-none whitespace-nowrap text-tape-ink" style={{ fontSize: px(CD.tape.text) }}>
            Midweek Mix
          </span>
        </span>
      </span>
    </>
  );
}
