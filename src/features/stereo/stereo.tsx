import Link from "next/link";
import type { ReactNode } from "react";
import { StereoMotion } from "@/features/stereo/motion";
import { LILAC, METAL, OVAL, PANEL, PRINTING, ROSE, StereoParts, VIEW } from "@/features/stereo/parts";

// The stereo on the Home page, in the Mauve dusk design with the bigger
// countdown (docs/design/stereo-option-d.svg): front-on, a black-plum body
// with rose-gold trim, two knurled knobs, a dial window showing the week, and
// the oval speaker with a smoked-glass display. The still drawing is one SVG;
// the parts that move (needle, knob pointers, "on air" light, speaker pulse)
// are drawn over it by StereoParts. The countdown (passed in as children)
// sits over the oval, which is also the link to the song picker. With
// `live`, everything moves with the clock (see StereoMotion); without it,
// the parts rest in place (while the page loads).

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

// Where the oval sits, as a box over the drawing.
export const OVAL_BOX = {
  left: percent(OVAL.cx - OVAL.rx, VIEW.width),
  top: percent(OVAL.cy - OVAL.ry, VIEW.height),
  width: percent(OVAL.rx * 2, VIEW.width),
  height: percent(OVAL.ry * 2, VIEW.height),
};

const FRAME = "@container relative mx-auto aspect-[640/560] w-full max-w-[20rem]";

export function Stereo({
  label,
  live,
  children,
}: {
  label: string;
  live?: { next: number; previous: number; serverNow: number; onAir: boolean };
  children: ReactNode;
}) {
  const content = (
    <>
      <StereoDrawing />
      <Link
        href="/pick"
        aria-label={label}
        className="absolute rounded-[50%] transition-colors hover:bg-lilac/10 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-lilac active:bg-lilac/20"
        style={OVAL_BOX}
      >
        {children}
      </Link>
    </>
  );

  if (live) {
    return (
      <StereoMotion {...live} className={FRAME} ovalBox={OVAL_BOX}>
        {content}
      </StereoMotion>
    );
  }
  return (
    <div className={FRAME}>
      {content}
      <StereoParts />
    </div>
  );
}

const SHADOW = "#0a090c";
const SEAM = "#4a3f4f";
const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

function StereoDrawing() {
  return (
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      className="absolute inset-0 size-full"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="radia-stereo-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#281f2b" />
          <stop offset="1" stopColor="#141015" />
        </linearGradient>
        <linearGradient id="radia-stereo-metal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1e2de" />
          <stop offset="0.55" stopColor={METAL} />
          <stop offset="1" stopColor="#e4d3cf" />
        </linearGradient>
        <linearGradient id="radia-stereo-panel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#141015" />
          <stop offset="1" stopColor={SHADOW} />
        </linearGradient>
        <linearGradient id="radia-stereo-cap" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#382e3c" />
          <stop offset="1" stopColor="#0f0d11" />
        </linearGradient>
        <radialGradient id="radia-stereo-floor" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#000" stopOpacity="0.75" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <pattern id="radia-stereo-mesh" width="7" height="7" patternUnits="userSpaceOnUse">
          <rect width="7" height="7" fill="#322a35" />
          <circle cx="1.75" cy="1.75" r="1.4" fill="#0b090d" />
          <circle cx="5.25" cy="5.25" r="1.4" fill="#0b090d" />
        </pattern>
      </defs>

      {/* Shadow on the ground */}
      <ellipse cx="320" cy="530" rx="270" ry="20" fill="url(#radia-stereo-floor)" />

      {/* Carry handle, wrapping round the sides */}
      <path
        d="M12 262V82Q12 42 52 42H588Q628 42 628 82V262"
        fill="none"
        stroke="#141015"
        strokeWidth="22"
        strokeLinecap="round"
      />
      <path d="M2 262V82Q2 32 52 32H588Q638 32 638 82V262" fill="none" stroke={SEAM} strokeWidth="1.2" />

      {/* Body, with its rose-gold edge */}
      <rect x="24" y="138" width="600" height="380" rx="22" fill="#070608" />
      <rect x="20" y="130" width="600" height="380" rx="22" fill="url(#radia-stereo-body)" />
      <rect x="21.5" y="131.5" width="597" height="377" rx="20.5" fill="none" stroke={METAL} strokeWidth="2" />
      <line x1="44" y1="132.5" x2="596" y2="132.5" stroke="#fff" strokeOpacity="0.3" />

      {/* Handle rivets */}
      <circle cx="12" cy="250" r="10" fill="url(#radia-stereo-metal)" stroke={SHADOW} strokeWidth="1.5" />
      <circle cx="628" cy="250" r="10" fill="url(#radia-stereo-metal)" stroke={SHADOW} strokeWidth="1.5" />

      <g transform={`translate(${PANEL.x} ${PANEL.y})`}>
        {/* The top panel: knobs, the dial window and the keys */}
        <rect x="16" y="14" width="568" height="122" rx="12" fill="url(#radia-stereo-metal)" />
        <rect x="19" y="17" width="562" height="116" rx="10" fill="url(#radia-stereo-panel)" />
        <Knob cx={66} />
        <Knob cx={534} />

        {/* The dial window: the week, from MON to SUN (the reveal, in rose) */}
        <rect x="114" y="27" width="372" height="62" rx="6" fill={SHADOW} stroke={SEAM} />
        <g
          className="font-stereo"
          fontSize="11"
          fill={PRINTING}
          textAnchor="middle"
          letterSpacing="1.5"
        >
          {DAYS.map((day, index) => (
            <text key={day} x={index === 6 ? 466 : 156 + index * 52} y="50" fill={day === "SUN" ? ROSE : undefined}>
              {day}
            </text>
          ))}
        </g>
        <line x1="138" y1="66" x2="482" y2="66" stroke={SEAM} strokeWidth="7" strokeDasharray="1 7.6" />
        <line x1="138" y1="72" x2="482" y2="72" stroke={SEAM} strokeWidth="1" />

        {/* Four rose-gold keys and a small lilac light */}
        {[196, 244, 292, 340].map((x) => (
          <rect key={x} x={x} y="101" width="40" height="17" rx="4" fill="url(#radia-stereo-metal)" stroke={SHADOW} />
        ))}
        <circle cx="410" cy="109.5" r="4.5" fill={SHADOW} stroke={SEAM} />
        <circle cx="410" cy="109.5" r="2.6" fill={LILAC} />

        <rect x="10" y="143" width="580" height="4" rx="2" fill="url(#radia-stereo-metal)" />

        {/* The rose-gold sweep beside the speaker */}
        <path d="M98 192Q58 258 98 324Q78 258 98 192Z" fill={METAL} />

        {/* The oval speaker: a soft shadow, the rose-gold rim, the grille, and
            the smoked-glass display the countdown sits on (118 by 76) */}
        <ellipse cx="254" cy="262" rx="144" ry="100" fill="#000" opacity="0.5" />
        <ellipse cx="252" cy="258" rx="142" ry="98" fill="url(#radia-stereo-metal)" />
        <ellipse cx="252" cy="258" rx="135" ry="91" fill="url(#radia-stereo-mesh)" />
        <ellipse cx="252" cy="258" rx="135" ry="91" fill="none" stroke="#000" strokeWidth="2" />
        <ellipse cx="252" cy="258" rx="118" ry="76" fill={SHADOW} stroke={SEAM} strokeWidth="1.2" />
        <path d="M155.24 220Q252 178.2 348.76 220Q252 198.72 155.24 230.64Z" fill="#fff" opacity="0.05" />

        {/* Sparkles */}
        <g fill={METAL}>
          <path d="M84 160L85.2 164.8L90 166L85.2 167.2L84 172L82.8 167.2L78 166L82.8 164.8Z" />
          <path d="M410 346L411.2 350.8L416 352L411.2 353.2L410 358L408.8 353.2L404 352L408.8 350.8Z" />
        </g>

        {/* The name, in script, and the model number */}
        <text
          x="500"
          y="284"
          fontSize="50"
          textAnchor="middle"
          fill="#e4cdd6"
          transform="rotate(-9 500 284)"
          className="font-script"
        >
          Radia
        </text>
        <text
          x="500"
          y="318"
          fontSize="9"
          letterSpacing="3"
          textAnchor="middle"
          fill={LILAC}
          className="font-stereo"
        >
          RD-07
        </text>

        <rect x="10" y="368" width="580" height="3" rx="1.5" fill={METAL} opacity="0.8" />
      </g>
    </svg>
  );
}

// A knurled knob (its pointer is drawn by StereoParts, so it can turn).
function Knob({ cx }: { cx: number }) {
  return (
    <g>
      <circle cx={cx} cy="75" r="43" fill="none" stroke={SEAM} strokeWidth="3" strokeDasharray="1 5" />
      <circle cx={cx} cy="75" r="34" fill="url(#radia-stereo-metal)" stroke={SHADOW} strokeWidth="1" />
      <circle cx={cx} cy="75" r="32" fill="none" stroke={METAL} strokeWidth="3" strokeDasharray="1.4 2" opacity="0.8" />
      <circle cx={cx} cy="75" r="25" fill="url(#radia-stereo-cap)" />
    </g>
  );
}
