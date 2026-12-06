import { inviteHeading } from "@/features/codes/invite-preview";
import { lookUpInvite } from "@/features/codes/look-up-invite";
import { drawShareCard } from "@/features/codes/share-card/draw";

// The picture on an invite link's preview card: "Sam invited you to Radia"
// or "Join Sunday Club on Radia" (see src/features/codes/share-card/draw.tsx).

export const alt = "An invitation to Radia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Drawing it takes a moment, so Vercel's servers keep each one for a day
// (a changed name shows within a day) and phones for an hour, which keeps
// it well within the free plan.
const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

export default async function Image({ params }: { params: Promise<{ kind: string; code: string }> }) {
  const { code } = await params;
  return drawShareCard({ heading: inviteHeading(await lookUpInvite(code)), cacheControl: CACHE_CONTROL });
}
