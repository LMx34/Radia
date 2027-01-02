import type { ReactNode } from "react";
import { AgentsNav } from "@/features/agents/nav";

// The links between Radia Agents' own pages, above each of them.
export default function AgentsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AgentsNav />
      {children}
    </>
  );
}
