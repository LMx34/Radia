import { drawShareCard } from "@/features/codes/share-card/draw";

// The picture on the preview card for any other Radia link (the main site,
// say): the name, the line about Radia and the stereo. Drawn once, when the
// site is built. Invite links have their own (src/app/(auth)/invite-preview).

export const alt = "Radia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return drawShareCard({});
}
