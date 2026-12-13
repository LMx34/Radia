"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { requestRefresh } from "@/components/pull-to-refresh";
import { wordmarkTap } from "./wordmark";

// "Radia" in the middle of Home's header. Tapping it scrolls Home back to the
// top if it's scrolled down at all, otherwise refreshes it, with pull to
// refresh's spinning dial. (On other pages, "Radia" is a plain link to Home.)
export function HomeWordmark() {
  const router = useRouter();

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    // Opening it in a new tab or window is left to the browser.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (wordmarkTap(window.scrollY) === "scroll-to-top") {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    } else {
      requestRefresh(() => router.refresh());
    }
  }

  return (
    <Link
      href="/"
      onClick={onClick}
      className="rounded-lg px-2 py-1.5 font-script text-[34px] leading-none text-wordmark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
    >
      Radia
    </Link>
  );
}
