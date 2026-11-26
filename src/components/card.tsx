import type { ReactNode } from "react";

// The rounded card used across Radia.
export function Card({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-lilac/20 bg-plum/80 p-6 shadow-xl shadow-black/30">
      {children}
    </section>
  );
}
