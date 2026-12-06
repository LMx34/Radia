// The parts of the stereo that move, drawn on a see-through layer over the
// still drawing (src/features/stereo/stereo.tsx), using the same coordinates:
//   - the lilac tuning needle, which travels across the week (MON to SUN);
//   - the pointers on the two knobs (seconds on the left, minutes on the right);
//   - the "on air" light, which glows lilac once you've picked your song;
//   - a ring that pulses out from the speaker every second.
// Without `live` they rest where the drawing always had them (while the page
// loads, for example).

export const VIEW = { width: 640, height: 560 };
// The front panel (everything below the handle) is drawn 20 units in and 130
// down, so docs/design/stereo-option-d.svg's numbers can be used as they are.
export const PANEL = { x: 20, y: 130 };
// The speaker's rose-gold rim (the smoked-glass display sits inside it,
// 118 by 76 units around the same centre).
export const OVAL = { cx: PANEL.x + 252, cy: PANEL.y + 258, rx: 142, ry: 98 };

export const LILAC = "#d0c0ee";
export const ROSE = "#f08aa2";
export const METAL = "#ad918e"; // rose gold
export const PRINTING = "#e8dfe9"; // the lettering on the stereo
const UNLIT = "#2a2630";

// The weekday scale the needle travels along (0 just after a reveal, 1 at
// the next one).
const SCALE = { from: 158, to: 502, top: 161, bottom: 215 };
const KNOBS = { left: { cx: 86, cy: 205, rest: -40 }, right: { cx: 554, cy: 205, rest: 55 } };
const ON_AIR = { cx: PANEL.x + 124, cy: PANEL.y + 174 };

export type StereoLive = {
  weekDone: number; // 0 just after a reveal, 1 at the next one
  second: number; // the clock's seconds since 1970, for the pulse and the left knob
  minute: number; // the same in minutes, for the right knob
  onAir: boolean; // you've picked a song for the next reveal
  urgent: boolean; // the last minute before the reveal
};

export function StereoParts({ live }: { live?: StereoLive }) {
  const needleX = live ? SCALE.from + live.weekDone * (SCALE.to - SCALE.from) : 326.6;

  return (
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      className="pointer-events-none absolute inset-0 size-full"
      aria-hidden="true"
      focusable="false"
    >
      {/* The speaker's pulse: a new ring each second (only with motion). */}
      {live && (
        <ellipse
          key={live.second}
          {...OVAL}
          fill="none"
          stroke={live.urgent ? ROSE : LILAC}
          strokeWidth={live.urgent ? 5 : 4}
          opacity="0"
          className="motion-safe:animate-speaker-pulse"
          style={{ transformBox: "fill-box", transformOrigin: "center" }}
        />
      )}

      {/* The tuning needle: a soft glow and a thin line, moving together. */}
      <g
        className="transition-transform duration-[1500ms] ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${needleX - SCALE.from}px)` }}
      >
        {[
          { width: 6, opacity: 0.25 },
          { width: 2, opacity: 1 },
        ].map(({ width, opacity }) => (
          <line
            key={width}
            x1={SCALE.from}
            y1={SCALE.top}
            x2={SCALE.from}
            y2={SCALE.bottom}
            stroke={LILAC}
            strokeWidth={width}
            strokeOpacity={opacity}
            strokeLinecap="round"
          />
        ))}
      </g>

      {/* Knob pointers. Each turns a notch at a time; once round, it starts
          again from the top without spinning backwards. */}
      <KnobPointer {...KNOBS.left} turn={live ? live.second : null} />
      <KnobPointer {...KNOBS.right} turn={live ? live.minute : null} />

      {/* "On air": lilac with a soft glow once your song is picked, dark
          until then. */}
      <circle {...ON_AIR} r="6" fill="#0a090c" stroke={METAL} strokeWidth="1.2" />
      {live?.onAir && (
        <circle {...ON_AIR} r="7" fill={LILAC} opacity="0.3" className="motion-safe:animate-on-air" />
      )}
      <circle {...ON_AIR} r="3.4" fill={live?.onAir ? LILAC : UNLIT} />
      {live?.onAir && (
        <text
          x={ON_AIR.cx}
          y={ON_AIR.cy - 12}
          fontSize="9"
          letterSpacing="1.5"
          textAnchor="middle"
          fill={LILAC}
          className="font-stereo"
        >
          ON AIR
        </text>
      )}
    </svg>
  );
}

// A knob's pointer, turned 6° per step (so 60 steps go all the way round).
// Without `turn` it rests at the angle in the drawing.
function KnobPointer({ cx, cy, rest, turn }: { cx: number; cy: number; rest: number; turn: number | null }) {
  const lap = turn === null ? 0 : Math.floor(turn / 60);
  const angle = turn === null ? rest : (turn % 60) * 6;
  return (
    <line
      key={lap}
      x1={cx}
      y1={cy - 20}
      x2={cx}
      y2={cy - 11}
      stroke={LILAC}
      strokeWidth="3"
      strokeLinecap="round"
      className="transition-transform duration-300 ease-[cubic-bezier(0.3,1.6,0.6,1)] motion-reduce:transition-none"
      style={{ transform: `rotate(${angle}deg)`, transformOrigin: `${cx}px ${cy}px` }}
    />
  );
}
