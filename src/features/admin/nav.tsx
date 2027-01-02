"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const PAGES = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/performance", label: "Performance" },
  { href: "/admin/mix", label: "Midweek Mix" },
  { href: "/admin/notifications", label: "Notifications" },
  { href: "/admin/feedback", label: "Feedback" },
  { href: "/admin/agents", label: "Radia Agents" },
] as const;

// A tab is the current one on its own page and on any page under it (Radia
// Agents has several). Everything is under the Overview, so that's only itself.
const isCurrent = (href: string, path: string) => path === href || (href !== "/admin" && path.startsWith(`${href}/`));

// The admin centre's pages as tabs, the current one underlined in the
// accent colour (like a Power BI report's page tabs). On a phone, where they
// don't fit, they're a drop-down instead: a button naming the current page,
// which opens the same links as a list. The list hangs from the whole header
// (the nearest positioned box), so it's on screen wherever the button wraps to.
export function AdminNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // A tap anywhere else, or Esc, closes the list.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <nav ref={nav} aria-label="Admin centre" className="flex items-center self-stretch">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="admin-pages"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center gap-2 rounded-md border border-admin-border bg-admin-card px-3 text-sm font-semibold transition hover:border-admin-axis focus-visible:outline-2 focus-visible:outline-admin-accent sm:hidden"
      >
        {PAGES.find(({ href }) => isCurrent(href, path))?.label ?? "Pages"}
        <svg viewBox="0 0 12 12" aria-hidden="true" className={`size-3 text-admin-text-2 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 4l4 4 4-4" />
        </svg>
      </button>
      <div
        id="admin-pages"
        className={`${open ? "flex" : "hidden"} absolute inset-x-4 top-full z-40 mt-1 flex-col overflow-hidden rounded-md border border-admin-border bg-admin-raised shadow-lg sm:static sm:mt-0 sm:flex sm:flex-row sm:self-stretch sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent sm:shadow-none`}
      >
        {PAGES.map(({ href, label }) => {
          const current = isCurrent(href, path);
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-12 items-center border-l-2 px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent sm:border-b-2 sm:border-l-0 ${
                current
                  ? "border-admin-accent text-admin-text"
                  : "border-transparent text-admin-text-2 hover:bg-admin-raised hover:text-admin-text"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
