// The parts of the stereo that move, drawn on a see-through layer over the
// still drawing (src/features/stereo/stereo.tsx), using the same coordinates:
//   - the red tuning needle, which travels across the dial during the week;
//   - the pointers on the two knobs (seconds on the left, minutes on the right);
//   - the "on air" light, which glows once you've picked your song;
//   - a ring that pulses out from the speaker every second.
// Without `live` they rest where the drawing always had them (while the page
// loads, for example).

export const VIEW = { width: 400, height: 360 };
export const OVAL = { cx: 178, cy: 247, rx: 112, ry: 63 };
export const INK = "#2a1450"; // dark lettering and outlines on the light front
export const LILAC = "#c7a8ff";
const SIGNAL = "#ff3347"; // countdown red

// The radio scale the needle travels along.
const SCALE = { from: 134, to: 290 };
const KNOBS = { left: { cx: 82, cy: 138 }, right: { cx: 318, cy: 138 } };
const ON_AIR = { cx: 86, cy: 194 };

export type StereoLive = {
  weekDone: number; // 0 just after a reveal, 1 at the next one
  second: number; // the clock's seconds since 1970, for the pulse and the left knob
  minute: number; // the same in minutes, for the right knob
  onAir: boolean; // you've picked a song for the next reveal
  urgent: boolean; // the last minute before the reveal
};

export function StereoParts({ live }: { live?: StereoLive }) {
  const needleX = live ? SCALE.from + live.weekDone * (SCALE.to - SCALE.from) : 212;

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
          stroke={live.urgent ? SIGNAL : LILAC}
          strokeWidth={live.urgent ? 4 : 3}
          opacity="0"
          className="motion-safe:animate-speaker-pulse"
          style={{ transformBox: "fill-box", transformOrigin: "center" }}
        />
      )}

      {/* The tuning needle */}
      <line
        x1={SCALE.from}
        y1="114"
        x2={SCALE.from}
        y2="141"
        stroke={SIGNAL}
        strokeWidth="1.6"
        strokeLinecap="round"
        className="transition-transform duration-[1500ms] ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${needleX - SCALE.from}px)` }}
      />

      {/* Knob pointers. Each turns a notch at a time; once round, it starts
          again from the top without spinning backwards. */}
      <KnobPointer {...KNOBS.left} turn={live ? live.second : 0} />
      <KnobPointer {...KNOBS.right} turn={live ? live.minute : 0} />

      {/* "On air": glowing red once your song is picked. */}
      {live?.onAir && (
        <circle
          {...ON_AIR}
          r="6"
          fill={SIGNAL}
          opacity="0.5"
          className="motion-safe:animate-on-air"
        />
      )}
      <circle {...ON_AIR} r={live?.onAir ? 3.4 : 3} fill={live?.onAir ? SIGNAL : INK} />
      {live?.onAir && (
        // To the dot's upper left, clear of the oval's outline.
        <text
          x={ON_AIR.cx - 7}
          y={ON_AIR.cy - 6}
          fontSize="5"
          fontWeight="800"
          letterSpacing="0.5"
          textAnchor="end"
          fill={SIGNAL}
          className="font-sans"
        >
          ON AIR
        </text>
      )}
    </svg>
  );
}

// A knob's pointer, turned 6° per step (so 60 steps go all the way round).
function KnobPointer({ cx, cy, turn }: { cx: number; cy: number; turn: number }) {
  const lap = Math.floor(turn / 60);
  return (
    <line
      key={lap}
      x1={cx}
      y1={cy - 9}
      x2={cx}
      y2={cy - 4}
      stroke={INK}
      strokeWidth="2"
      strokeLinecap="round"
      className="transition-transform duration-300 ease-[cubic-bezier(0.3,1.6,0.6,1)] motion-reduce:transition-none"
      style={{ transform: `rotate(${(turn % 60) * 6}deg)`, transformOrigin: `${cx}px ${cy}px` }}
    />
  );
}
