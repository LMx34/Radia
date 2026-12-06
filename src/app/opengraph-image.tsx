import { drawShareCard } from "@/features/codes/share-card/draw";

// The picture on the preview card for any other Radia link (the main site,
// say): the name, the line about Radia and the stereo. Invite links have
// their own (src/app/(auth)/invite-preview). It's the same until the next
// release, so Vercel's servers keep it (each release starts afresh).

export const alt = "Radia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return drawShareCard({ cacheControl: "public, max-age=86400, s-maxage=31536000" });
}
