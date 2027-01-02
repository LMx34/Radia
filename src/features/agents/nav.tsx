"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/admin/agents", label: "Chat" },
  { href: "/admin/agents/plans", label: "Plans" },
  { href: "/admin/agents/data", label: "Data and spending" },
] as const;

export function AgentsNav() {
  const path = usePathname();
  return (
    <nav aria-label="Radia Agents" className="mb-5 flex w-fit max-w-full overflow-x-auto rounded-md border border-admin-border bg-admin-card p-1">
      {PAGES.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
          className={`flex min-h-10 items-center rounded px-4 text-sm font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${
            path === href ? "bg-admin-raised text-admin-text" : "text-admin-text-2 hover:text-admin-text"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
