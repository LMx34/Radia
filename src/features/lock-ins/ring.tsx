import type { ReactNode } from "react";

// A softly glowing green ring around the photo of a group-mate or friend
// who's locked in (picked a song for the upcoming reveal), on a group's page
// and on People. Everyone else looks as usual. The thin gap between photo
// and ring is the card's colour.
const RING = "0 0 0 2px var(--color-plum), 0 0 0 4px #4ade80, 0 0 14px 3px rgb(74 222 128 / 0.45)";

export function LockedInRing({ lockedIn, children }: { lockedIn: boolean; children: ReactNode }) {
  if (!lockedIn) return children;
  return (
    <span data-locked-in className="inline-flex shrink-0 rounded-full" style={{ boxShadow: RING }}>
      {children}
    </span>
  );
}
