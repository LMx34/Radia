"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useSyncExternalStore } from "react";

// The page before this one, within Radia: null if Radia was opened on this
// page. Kept in memory only, so it starts afresh whenever Radia is opened.
let previousPath: string | null = null;
let currentPath: string | null = null;
const listeners = new Set<() => void>();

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
      listeners.forEach((listener) => listener());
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

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Whether there's a page in Radia to go back to from `pathname`. (Just after
// moving to a new page, before TrackNavigation has caught up, the page you
// came from is still `currentPath`.)
function canGoBackFrom(pathname: string): boolean {
  const from = currentPath && currentPath !== pathname ? currentPath : previousPath;
  return Boolean(from && !NOT_BACK_TARGETS.test(from));
}

// "← Back", like a phone's back button: returns to the page you came from in
// Radia. (On an iPhone home-screen app there's no browser back button.) If
// you opened this page from a link, there's nowhere in Radia to go back to,
// so it goes to `fallback` instead, and says so (e.g. "← Feed").
export function BackLink({
  fallback = "/people",
  fallbackLabel = "Back",
}: {
  fallback?: string;
  fallbackLabel?: string;
}) {
  // It reads the page's address, so it waits for the page to load (until
  // then, a plain "← Back").
  return (
    <Suspense
      fallback={
        <Link href={fallback} data-back-link className="inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline">
          ← Back
        </Link>
      }
    >
      <SmartBackLink fallback={fallback} fallbackLabel={fallbackLabel} />
    </Suspense>
  );
}

function SmartBackLink({ fallback, fallbackLabel }: { fallback: string; fallbackLabel: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const canGoBack = useSyncExternalStore(
    subscribe,
    () => canGoBackFrom(pathname),
    () => true,
  );
  return (
    <Link
      href={fallback}
      data-back-link
      onClick={(event) => {
        if (canGoBackFrom(pathname) && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
      className="inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline"
    >
      ← {canGoBack ? "Back" : fallbackLabel}
    </Link>
  );
}
