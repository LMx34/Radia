import type { CSSProperties } from "react";

// Fairy lights wrapped around a card, the stereo or an album cover: a dark
// green wire hugging the edge just outside it, with little glowing bulbs
// along all four sides, each tilted a little as on a real string. Put it
// inside an element that is `relative`; it ignores taps and takes no room.
// Only shown during the Christmas season (the `christmas:` variant), and the
// bulbs twinkle unless the device asks for reduced motion.

const COLOURS = ["text-bulb-red", "text-bulb-gold", "text-bulb-pine", "text-bulb-blue", "text-bulb-pink"];

type Edge = "top" | "right" | "bottom" | "left";

// Which way a bulb on each edge points (outwards), in degrees. A bulb lying
// flat along the bottom wire points along it instead (see `bottom`).
const OUTWARD: Record<Edge, number> = {
  top: 0,
  right: 90,
  bottom: 180,
  left: 270,
};

type Bulb = { edge: Edge; at: number; tilt: number };

// Bulbs evenly spaced along each edge, clear of the rounded corners, going
// round clockwise from the top left so the colours run on round the corner.
function bulbs(across: number, down: number): Bulb[] {
  const spaced = (count: number) => Array.from({ length: count }, (_, index) => ((index + 1) / (count + 1)) * 100);
  const list: Bulb[] = [];
  for (const at of spaced(across)) list.push({ edge: "top", at, tilt: 0 });
  for (const at of spaced(down)) list.push({ edge: "right", at, tilt: 0 });
  for (const at of spaced(across).reverse()) list.push({ edge: "bottom", at, tilt: 0 });
  for (const at of spaced(down).reverse()) list.push({ edge: "left", at, tilt: 0 });
  // Alternate the tilt, so the string looks twisted rather than ruled.
  return list.map((bulb, index) => ({ ...bulb, tilt: index % 2 ? 18 : -18 }));
}

function place({ edge, at }: Bulb): CSSProperties {
  switch (edge) {
    case "top":
      return { left: `${at}%`, top: 0 };
    case "bottom":
      return { left: `${at}%`, top: "100%" };
    case "left":
      return { left: 0, top: `${at}%` };
    case "right":
      return { left: "100%", top: `${at}%` };
  }
}

function angle(bulb: Bulb, bottom: "out" | "flat"): number {
  if (bulb.edge === "bottom" && bottom === "flat") return bulb.tilt > 0 ? 100 : -100;
  return OUTWARD[bulb.edge] + bulb.tilt;
}

export function FairyLights({
  across = 7,
  down = 3,
  radius = 22,
  className = "-inset-1",
  bottom = "flat",
  style,
}: {
  across?: number; // bulbs along the top and the bottom
  down?: number; // bulbs down each side
  radius?: number; // the wire's corner radius, in px (the card's plus the gap)
  className?: string; // where the wire sits, e.g. "-inset-1" for 4px outside
  // The bottom edge's bulbs: hanging out below ("out"), or lying flat along
  // the wire ("flat", the default) so they don't cover the text underneath.
  bottom?: "out" | "flat";
  style?: CSSProperties; // or where it sits, as a style (the stereo's body)
}) {
  return (
    <span
      aria-hidden="true"
      data-festive-lights
      className={`pointer-events-none absolute z-10 hidden border-[1.5px] border-bulb-wire christmas:block ${className}`}
      style={{ borderRadius: radius, ...style }}
    >
      {bulbs(across, down).map((bulb, index) => (
        <span key={index} className={`absolute size-0 ${COLOURS[index % COLOURS.length]}`} style={place(bulb)}>
          {/* Rotated about the wire, the bulb stands out from it. */}
          <span
            className="absolute bottom-0 left-0 block origin-bottom"
            style={{
              transform: `translateX(-50%) rotate(${angle(bulb, bottom)}deg)`,
            }}
          >
            <span
              className="block h-[10px] w-[7px] rounded-[50%_50%_45%_45%/60%_60%_40%_40%] bg-current shadow-[0_0_7px_1px_currentColor] motion-safe:animate-twinkle"
              style={{
                animationDelay: `${-((index * 0.37) % 1.9).toFixed(2)}s`,
              }}
            />
            {/* The little cap where it meets the wire. */}
            <span className="mx-auto block h-[3px] w-[5px] rounded-b-[1px] bg-bulb-wire" />
          </span>
        </span>
      ))}
    </span>
  );
}
