import type { Metadata } from "next";
import { MixScreen } from "@/features/mix/screen";

export const metadata: Metadata = { title: "Midweek Mix" };

// The Midweek Mix pop-out, opened from a page in Radia (Home's CD): Next.js
// intercepts /mix and shows it over that page, which stays behind it. Back
// closes it. (Opened directly, /mix shows src/app/(app)/mix/page.tsx.)
export default function MixOverPage() {
  return <MixScreen />;
}
