"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/performance", label: "Performance" },
  { href: "/admin/mix", label: "Midweek Mix" },
  { href: "/admin/notifications", label: "Notifications" },
] as const;

// The admin centre's pages as tabs, the current one underlined in the
// accent colour (like a Power BI report's page tabs). They scroll sideways
// where they don't all fit.
export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin centre" className="flex max-w-full self-stretch overflow-x-auto">
      {PAGES.map(({ href, label }) => {
        const current = path === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-12 shrink-0 items-center border-b-2 px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${
              current
                ? "border-admin-accent text-admin-text"
                : "border-transparent text-admin-text-2 hover:bg-admin-raised hover:text-admin-text"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
