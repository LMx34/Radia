import type { ReactNode } from "react";

// The rounded card used across Radia.
export function Card({ children }: { children: ReactNode }) {
  return <section className="rounded-[18px] border border-line bg-surface p-3.5">{children}</section>;
}
