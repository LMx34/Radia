import type { Metadata } from "next";
import { MixScreen } from "@/features/mix/screen";

export const metadata: Metadata = { title: "Midweek Mix" };

// The Midweek Mix pop-out opened directly: a link to /mix, a refresh, or the
// Home Screen app reopening on it. It shows over the empty app, and closing
// it goes to Home. (Opened from a page in Radia, the pop-out shows over that
// page instead: src/app/(app)/@modal/(.)mix/page.tsx.)
export default function MixPage() {
  return <MixScreen direct />;
}
