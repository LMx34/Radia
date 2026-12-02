"use client";

import Link from "next/link";
import { Burst } from "@/features/reveal/burst";
import { useSeenReveal } from "@/features/reveal/clock";

// "The picks are in!": shown on Home after a reveal, until this device has
// watched that week's picks on the Feed. Its button plays the reveal.
export function RevealBanner({ revealAt, count, when }: { revealAt: number; count: number; when: string }) {
  const seen = useSeenReveal();
  // Unknown until the page has loaded in the browser; then hidden if seen.
  if (seen === undefined || seen === String(revealAt)) return null;

  return (
    <section
      aria-labelledby="picks-are-in"
      className="relative overflow-hidden rounded-3xl border border-lilac/40 bg-gradient-to-br from-grape to-plum p-6 text-center shadow-xl shadow-black/30 motion-safe:animate-rise-in"
    >
      <Burst />
      <p className="text-xs font-bold tracking-[0.3em] text-signal uppercase">● New this week</p>
      <h2 id="picks-are-in" className="mt-2 text-2xl font-semibold">
        The picks are in!
      </h2>
      <p className="mt-1 text-sm text-balance text-mist">
        {count === 1 ? "1 song was" : `${count} songs were`} revealed {when}.
      </p>
      <Link
        href="/feed?reveal=1"
        className="relative mt-5 block rounded-full bg-lilac py-3 font-semibold text-night transition hover:bg-lilac-soft"
      >
        See the reveal
      </Link>
    </section>
  );
}
