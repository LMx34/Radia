"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

// The page before this one, within Radia: null if Radia was opened on this
// page. Kept in memory only, so it starts afresh whenever Radia is opened.
let previousPath: string | null = null;
let currentPath: string | null = null;

// Pages that are poor places to go "back" to: you've just logged in there,
// or used an invite link.
const NOT_BACK_TARGETS = /^\/(?:login|signup|add\/|join\/)/;

// Notes each page change, so "← Back" knows where you came from. It sits in
// the logged-in layout, which stays on screen as you move between pages.
export function TrackNavigation() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname !== currentPath) {
      previousPath = currentPath;
      currentPath = pathname;
    }
  }, [pathname]);
  useEffect(
    () => () => {
      previousPath = null;
      currentPath = null;
    },
    [],
  );
  return null;
}

// "← Back", like a phone's back button: returns to the page you came from in
// Radia. (On an iPhone home-screen app there's no browser back button.) If
// you opened this page from a link, there's nowhere in Radia to go back to,
// so it goes to `fallback` instead.
export function BackLink({ fallback = "/people" }: { fallback?: string }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      onClick={(event) => {
        if (previousPath && !NOT_BACK_TARGETS.test(previousPath) && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
      className="text-sm font-semibold text-lilac hover:underline"
    >
      ← Back
    </Link>
  );
}
