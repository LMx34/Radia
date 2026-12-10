"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

// The header on every logged-in page except Home: "Radia" on the left (a link
// to Home) and your avatar in the top-right corner. Home has its own, with
// the Midweek Mix CD (HomeHeader).
export function SiteHeader({ avatar }: { avatar: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return null;
  return (
    <header className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1">
      <Link href="/" className="font-script text-[34px] leading-normal text-wordmark">
        Radia
      </Link>
      {avatar}
    </header>
  );
}
