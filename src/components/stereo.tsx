import Link from "next/link";
import type { ReactNode } from "react";
import { StereoMotion } from "@/components/stereo-motion";
import { INK, LILAC, OVAL, StereoParts, VIEW } from "@/components/stereo-parts";

// The retro stereo on the Home page, based on Lewis's sketch. The still
// drawing is one SVG; the parts that move (needle, knobs, "on air" light,
// speaker pulse) are drawn over it by StereoParts. The countdown (passed in
// as children) sits over the oval speaker window, which is also the link to
// the song picker. With `live`, everything moves with the clock (see
// StereoMotion); without it, the parts rest in place (while the page loads).

const HANDLE = "#140a26";

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

// Where the oval sits, as a box over the drawing.
export const OVAL_BOX = {
  left: percent(OVAL.cx - OVAL.rx, VIEW.width),
  top: percent(OVAL.cy - OVAL.ry, VIEW.height),
  width: percent(OVAL.rx * 2, VIEW.width),
  height: percent(OVAL.ry * 2, VIEW.height),
};

const FRAME = "@container relative mx-auto aspect-[400/360] w-full max-w-[26rem]";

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
        className="absolute rounded-[50%] transition-colors hover:bg-lilac/10 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-lilac active:bg-lilac/25"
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
          <stop offset="0" stopColor="#7a55c9" />
          <stop offset="1" stopColor="#4b2b90" />
        </linearGradient>
        <linearGradient id="radia-stereo-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7f2ff" />
          <stop offset="1" stopColor="#e6d9ff" />
        </linearGradient>
        <radialGradient id="radia-stereo-dial" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#dccbff" />
          <stop offset="1" stopColor="#8d6fd3" />
        </radialGradient>
        <pattern id="radia-stereo-grille" width="6.5" height="6.5" patternUnits="userSpaceOnUse">
          <circle cx="3.25" cy="3.25" r="1.1" fill="#ebe1fc" />
        </pattern>
      </defs>

      {/* Shadow on the ground */}
      <ellipse cx="200" cy="349" rx="170" ry="7" fill="#000" opacity="0.35" />

      {/* Carry handle, wrapping round the sides */}
      <path
        d="M12 136V46Q12 14 44 14H356Q388 14 388 46V136"
        fill="none"
        stroke={HANDLE}
        strokeWidth="14"
        strokeLinecap="round"
      />
      <path
        d="M12 128V46Q12 14 44 14H356Q388 14 388 46V128"
        fill="none"
        stroke={LILAC}
        strokeOpacity="0.35"
        strokeWidth="1.2"
        strokeDasharray="4 4"
      />

      {/* Feet */}
      <rect x="62" y="330" width="46" height="16" rx="6" fill={HANDLE} />
      <rect x="292" y="330" width="46" height="16" rx="6" fill={HANDLE} />

      {/* Body */}
      <rect x="16" y="80" width="368" height="258" rx="30" fill="url(#radia-stereo-body)" />
      <rect
        x="17"
        y="81"
        width="366"
        height="256"
        rx="29"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.2"
        strokeWidth="1.5"
      />

      {/* Handle pivots */}
      {[12, 388].map((x) => (
        <g key={x}>
          <circle cx={x} cy="136" r="12" fill={HANDLE} />
          <circle cx={x} cy="136" r="5.5" fill="url(#radia-stereo-dial)" />
        </g>
      ))}

      {/* Front panel */}
      <rect
        x="34"
        y="96"
        width="332"
        height="226"
        rx="20"
        fill="url(#radia-stereo-face)"
        stroke="#b49be6"
        strokeWidth="1.5"
      />

      <TuningPanel />

      {/* Speaker section: the arc, the dot and the sparkles from the sketch */}
      <path d="M58 198Q34 247 58 296" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      {[
        [48, 186],
        [352, 186],
        [48, 310],
        [352, 310],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} d={sparkle(x, y)} fill={INK} />
      ))}

      {/* The oval speaker window (the countdown is laid over it) */}
      <ellipse {...OVAL} fill="#fdfaff" />
      <ellipse {...OVAL} fill="url(#radia-stereo-grille)" />
      <ellipse {...OVAL} fill="none" stroke={INK} strokeWidth="4" />
      <ellipse
        cx={OVAL.cx}
        cy={OVAL.cy}
        rx={OVAL.rx - 6}
        ry={OVAL.ry - 6}
        fill="none"
        stroke={LILAC}
        strokeOpacity="0.7"
        strokeWidth="1.2"
      />

      {/* The name, in script */}
      <text
        x="318"
        y="298"
        transform="rotate(-10 318 298)"
        textAnchor="middle"
        fontSize="26"
        fill={INK}
        className="font-script"
      >
        Radia
      </text>
    </svg>
  );
}

// The dark strip along the top: two dials, the radio scale and the buttons.
function TuningPanel() {
  const fm = ["88", "92", "96", "100", "104", "108"];
  const am = ["530", "700", "900", "1200", "1400", "1600"];
  const column = (index: number) => 140 + index * 28.5;

  return (
    <g>
      <rect x="46" y="108" width="308" height="60" rx="12" fill="#1c0e36" stroke="#4b2a86" strokeWidth="1.5" />

      <Dial cx={82} cy={138} />
      <Dial cx={318} cy={138} />

      {/* Radio scale */}
      <g className="font-mono" fill={LILAC}>
        <text x="116" y="124" fontSize="6" fontWeight="700" fill="#fff">
          FM
        </text>
        <text x="116" y="138" fontSize="6" fontWeight="700" fill="#fff">
          AM
        </text>
        {fm.map((label, index) => (
          <text key={label} x={column(index)} y="124" fontSize="6" textAnchor="middle">
            {label}
          </text>
        ))}
        {am.map((label, index) => (
          <text key={label} x={column(index)} y="138" fontSize="5.5" textAnchor="middle">
            {label}
          </text>
        ))}
      </g>
      <line x1="134" y1="129" x2="290" y2="129" stroke={LILAC} strokeOpacity="0.45" strokeWidth="0.8" />
      <line
        x1="134"
        y1="129"
        x2="290"
        y2="129"
        stroke={LILAC}
        strokeOpacity="0.7"
        strokeWidth="3"
        strokeDasharray="0.8 4.9"
      />

      {/* Buttons: play/pause, back, forward, mode */}
      {[128, 158, 188, 218].map((x) => (
        <rect key={x} x={x} y="146" width="24" height="13" rx="4" fill={LILAC} />
      ))}
      <g fill="#1c0e36">
        <path d="M135 149.5L139.5 152.5L135 155.5Z" />
        <rect x="141" y="149.5" width="1.6" height="6" />
        <rect x="143.6" y="149.5" width="1.6" height="6" />
        <rect x="165" y="149.5" width="1.5" height="6" />
        <path d="M171 149.5L166.8 152.5L171 155.5Z" />
        <path d="M175 149.5L170.8 152.5L175 155.5Z" />
        <path d="M195 149.5L199.2 152.5L195 155.5Z" />
        <path d="M199 149.5L203.2 152.5L199 155.5Z" />
        <rect x="203.5" y="149.5" width="1.5" height="6" />
        <text x="230" y="154.6" fontSize="5" fontWeight="800" textAnchor="middle" className="font-sans">
          MODE
        </text>
      </g>

      {/* Slide switch */}
      <rect x="252" y="147" width="30" height="11" rx="5.5" fill={INK} stroke={LILAC} strokeOpacity="0.6" />
      <rect x="254" y="149" width="13" height="7" rx="3.5" fill={LILAC} />
    </g>
  );
}

function Dial({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r="24.5"
        fill="none"
        stroke={LILAC}
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeDasharray="1 3"
      />
      <circle cx={cx} cy={cy} r="19" fill="url(#radia-stereo-dial)" />
      <circle
        cx={cx}
        cy={cy}
        r="17.5"
        fill="none"
        stroke="#6b4bb0"
        strokeOpacity="0.7"
        strokeWidth="3"
        strokeDasharray="1.4 1.4"
      />
      <circle cx={cx} cy={cy} r="10" fill="url(#radia-stereo-dial)" stroke="#8a6ad0" strokeWidth="1" />
    </g>
  );
}

// A four-pointed sparkle centred on (x, y).
function sparkle(x: number, y: number, size = 5): string {
  return `M${x} ${y - size}Q${x} ${y} ${x + size} ${y}Q${x} ${y} ${x} ${y + size}Q${x} ${y} ${x - size} ${y}Q${x} ${y} ${x} ${y - size}Z`;
}
