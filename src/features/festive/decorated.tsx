import type { ReactNode } from "react";
import { FairyLights } from "@/features/festive/lights";
import { SnowDrift } from "@/features/festive/snow";

// Wraps a card (rounded 18px, as Radia's cards are) in fairy lights with a
// drift of snow on top, in the Christmas season only. Out of season it's just
// a plain box around the card. `snow` picks one of the drift outlines.
export function Decorated({
  children,
  snow = 0,
  className = "",
}: {
  children: ReactNode;
  snow?: number;
  className?: string; // for the box around it all, such as an entrance animation
}) {
  return (
    <div className={`relative ${className}`}>
      {children}
      <FairyLights />
      {/* Over just over half the top, so some bulbs still show. */}
      <SnowDrift variant={snow} className={`-top-5 h-[26px] w-[58%] ${snow % 2 ? "right-3" : "left-3"}`} />
    </div>
  );
}
