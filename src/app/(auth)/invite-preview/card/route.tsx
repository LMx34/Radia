import { inviteHeading } from "@/features/codes/invite-preview";
import { drawShareCard } from "@/features/codes/share-card/draw";

// The general invitation picture, "You’ve been invited to Radia", for every
// invite link whose code doesn't match anyone (replaced, or never right).
// It's the same for all of them until the next release, so it's drawn once,
// when the site is built, and a made-up code never has a picture of its own
// drawn.

export function GET() {
  return drawShareCard({ heading: inviteHeading(null), cacheControl: "public, max-age=86400, s-maxage=31536000" });
}
