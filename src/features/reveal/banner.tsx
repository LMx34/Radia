"use client";

import Link from "next/link";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { Decorated } from "@/features/festive/decorated";
import { Burst } from "@/features/reveal/burst";
import { useSeenReveal } from "@/features/reveal/clock";

// "The picks are in!": shown on Home after a reveal, until this device has
// watched that week's picks on the Feed. Its button plays the reveal.
export function RevealBanner({ revealAt, count, when }: { revealAt: number; count: number; when: string }) {
  const seen = useSeenReveal();
  // Unknown until the page has loaded in the browser; then hidden if seen.
  if (seen === undefined || seen === String(revealAt)) return null;

  return (
    // The lights and snow (at Christmas) rise in with it.
    <Decorated variant={2} className="motion-safe:animate-rise-in">
      <section
        aria-labelledby="picks-are-in"
        className="relative overflow-hidden rounded-[18px] border border-rose-tint-line bg-gradient-to-br from-avatar to-surface p-5 text-center"
      >
        <Burst />
        <p className="text-[11px] font-semibold tracking-[1px] text-rose uppercase">● New this week</p>
        <h2 id="picks-are-in" className="mt-1 font-script text-5xl leading-tight text-wordmark">
          The picks are in!
        </h2>
        <p className="mt-1 text-sm text-balance text-text-muted">
          {count === 1 ? "1 song was" : `${count} songs were`} revealed {when}.
        </p>
        <Link
          href="/feed?reveal=1"
          className={`relative mt-4 ${PRIMARY_BUTTON}`}
        >
          See the reveal
        </Link>
      </section>
    </Decorated>
  );
}
