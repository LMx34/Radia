"use client";

import { useCallback, useRef, useState, type CSSProperties } from "react";

// A one-off burst of confetti and music notes flying out from the middle of
// its box, e.g. out of the stereo's speaker at the reveal. It plays when it
// first appears (give it a new `key` to play it again) and is skipped for
// anyone whose device asks for reduced motion. Once every piece has landed
// it removes itself: Radia keeps pages you've left in the background, hidden,
// and the browser would otherwise play it again when you come back. Leaving
// mid-burst cuts the pieces short ("animationcancel"), which counts too.

// Lilac, rose, dusty pink and white.
const COLOURS = ["#d0c0ee", "#f08aa2", "#e4cdd6", "#ffffff"];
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
  const [over, setOver] = useState(false);
  const landed = useRef(0);
  const land = useCallback(() => {
    landed.current += 1;
    if (landed.current >= PIECES.length) setOver(true);
  }, []);
  if (over) return null;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none overflow-visible ${className}`}
      onAnimationEnd={land}
      // React has no onAnimationCancel. Added directly, and left in place
      // while the page is hidden (that's when it fires); adding the same
      // listener again does nothing.
      ref={(node) => node?.addEventListener("animationcancel", land)}
    >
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
