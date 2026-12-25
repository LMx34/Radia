import type { ReactNode } from "react";
import { FairyLights } from "@/features/festive/lights";
import { Streamers } from "@/features/festive/new-year";
import { SnowDrift } from "@/features/festive/snow";

// Wraps a card (rounded 18px, as Radia's cards are) in the festive look of
// the day: fairy lights with a drift of snow on top at Christmas, streamers
// and confetti over the top edge at New Year (no tinsel on Home: Ben, 25
// December 2026). Out of season it's just a plain
// box around the card. `variant` picks the drift's outline and which way
// things lean, so neighbouring cards differ.
export function Decorated({
  children,
  variant = 0,
  className = "",
}: {
  children: ReactNode;
  variant?: number;
  className?: string; // for the box around it all, such as an entrance animation
}) {
  return (
    <div className={`relative ${className}`}>
      {children}
      <FairyLights />
      {/* Over just over half the top, so some bulbs still show. */}
      <SnowDrift variant={variant} className={`-top-5 h-[26px] w-[58%] ${variant % 2 ? "right-3" : "left-3"}`} />
      <Streamers flip={variant % 2 === 1} />
    </div>
  );
}
