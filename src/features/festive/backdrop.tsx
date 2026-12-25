import { Fireworks } from "@/features/festive/new-year";
import { Snowfall } from "@/features/festive/snow";

// Behind Home and the Feed: falling snow at Christmas, fireworks at New Year
// (each shown only in its own season, and never for reduced motion).
export function FestiveBackdrop() {
  return (
    <>
      <Snowfall />
      <Fireworks />
    </>
  );
}
