"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/performance", label: "Performance" },
] as const;

// The admin centre's three pages, with the current one in lilac.
export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin centre" className="flex gap-1 overflow-x-auto">
      {PAGES.map(({ href, label }) => {
        const current = path === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-11 items-center rounded-full px-4 font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
              current ? "bg-surface-raised text-lilac" : "text-text-muted hover:text-text"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
