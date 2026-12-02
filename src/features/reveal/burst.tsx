import type { CSSProperties } from "react";
import { GROUP_COLOURS } from "@/features/people/groups";

// A one-off burst of confetti and music notes flying out from the middle of
// its box, e.g. out of the stereo's speaker at the reveal. It plays when it
// first appears (give it a new `key` to play it again) and is skipped for
// anyone whose device asks for reduced motion.

const COLOURS = [...Object.values(GROUP_COLOURS), "#c7a8ff", "#ff3347"];
const NOTES = ["♪", "♫", "♬"];

// The pieces are spread with the "golden angle" so they fan out evenly. They
// don't use random numbers, so the page looks the same on the server and in
// the browser.
const PIECES = Array.from({ length: 26 }, (_, index) => {
  const angle = (index * 137.5 * Math.PI) / 180;
  const distance = 80 + ((index * 41) % 70);
  return {
    x: Math.round(Math.cos(angle) * distance * 1.4),
    y: Math.round(Math.sin(angle) * distance - 25),
    spin: ((index * 67) % 360) - 180,
    delay: (index % 5) * 0.06,
    colour: COLOURS[index % COLOURS.length],
    note: index % 3 === 0 ? NOTES[index % NOTES.length] : null,
  };
});

export function Burst({ className = "absolute inset-0" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none overflow-visible ${className}`}>
      {PIECES.map((piece, index) => (
        <span
          key={index}
          className="absolute top-1/2 left-1/2 opacity-0 motion-safe:animate-burst motion-reduce:hidden"
          style={
            {
              "--burst-x": `${piece.x}px`,
              "--burst-y": `${piece.y}px`,
              "--burst-spin": `${piece.spin}deg`,
              animationDelay: `${piece.delay}s`,
              color: piece.colour,
            } as CSSProperties
          }
        >
          {piece.note ? (
            <span className="block text-2xl leading-none font-bold drop-shadow">{piece.note}</span>
          ) : (
            <span
              className={`block ${index % 2 ? "h-2 w-3.5 rounded-sm" : "size-2.5 rounded-full"}`}
              style={{ backgroundColor: piece.colour }}
            />
          )}
        </span>
      ))}
    </span>
  );
}
