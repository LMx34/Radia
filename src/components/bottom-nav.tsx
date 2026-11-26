"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The bar along the bottom of every logged-in page, from Lewis's old designs:
// music note → Feed, house → Home, planet → People.
// `also`: other pages that belong under the same icon.
const ITEMS = [
  { href: "/feed", label: "Feed", Icon: MusicNoteIcon, also: [] },
  { href: "/", label: "Home", Icon: HouseIcon, also: [] },
  { href: "/people", label: "People", Icon: PlanetIcon, also: ["/groups/", "/add/", "/join/"] },
];

export function BottomNav() {
  return <NavBar pathname={usePathname()} />;
}

// Shown for a moment while the page's address is still being worked out
// (on pages like a profile), with nothing highlighted yet.
export function BottomNavPlaceholder() {
  return <NavBar pathname={null} />;
}

function NavBar({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-lilac/15 bg-night/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
    >
      <ul className="mx-auto flex max-w-md items-center justify-around">
        {ITEMS.map(({ href, label, Icon, also }) => {
          const current =
            pathname !== null &&
            (href === "/"
              ? pathname === "/"
              : [href, ...also].some((prefix) => pathname.startsWith(prefix)));
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex flex-col items-center gap-1 px-6 pt-3 pb-2 transition-colors ${
                  current ? "text-lilac" : "text-mist/70 hover:text-lilac-soft"
                }`}
              >
                <Icon />
                <span className="sr-only">{label}</span>
                <span
                  aria-hidden="true"
                  className={`size-1 rounded-full ${current ? "bg-lilac" : "bg-transparent"}`}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  className: "size-7",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function MusicNoteIcon() {
  return (
    <svg {...iconProps}>
      <path d="M9 18V6l11-2.5v12" />
      <path d="M9 9.5l11-2.5" />
      <ellipse cx="6.5" cy="18" rx="2.5" ry="2" fill="currentColor" />
      <ellipse cx="17.5" cy="15.5" rx="2.5" ry="2" fill="currentColor" />
    </svg>
  );
}

function HouseIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3.5 11L12 4l8.5 7" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

function PlanetIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="6" />
      {/* The ring: its front passes over the planet, its back is hidden behind it */}
      <g transform="rotate(-25 12 12)">
        <path d="M2 12A10 3.2 0 0 0 22 12" />
        <path d="M2 12A10 3.2 0 0 1 6.64 9.3" />
        <path d="M17.36 9.3A10 3.2 0 0 1 22 12" />
      </g>
    </svg>
  );
}
