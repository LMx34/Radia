"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The bar along the bottom of every logged-in page, from Lewis's old designs:
// music note → Feed, house → Home, planet → People (with a rose dot when a
// friend request is waiting, or a friend has added you to a group you haven't
// opened). The page you're on sits in a lilac pill.
// Tapping the page you're already on scrolls it back to the top, as in
// Instagram.
// `also`: other pages that belong under the same icon.
const ITEMS = [
  { href: "/feed", label: "Feed", Icon: MusicNoteIcon, also: [] },
  { href: "/", label: "Home", Icon: HouseIcon, also: [] },
  { href: "/people", label: "People", Icon: PlanetIcon, also: ["/groups/", "/add/", "/join/"] },
];

export function BottomNav({ friendRequests = 0, newGroups = 0 }: { friendRequests?: number; newGroups?: number }) {
  return <NavBar pathname={usePathname()} friendRequests={friendRequests} newGroups={newGroups} />;
}

// Shown for a moment while the page's address is still being worked out
// (on pages like a profile), with nothing highlighted yet.
export function BottomNavPlaceholder() {
  return <NavBar pathname={null} friendRequests={0} newGroups={0} />;
}

function NavBar({ pathname, friendRequests, newGroups }: { pathname: string | null; friendRequests: number; newGroups: number }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-divider bg-nav/95 pt-2 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur-md"
    >
      <ul className="mx-auto flex max-w-md items-center justify-around">
        {ITEMS.map(({ href, label, Icon, also }) => {
          const current =
            pathname !== null &&
            (href === "/"
              ? pathname === "/"
              : [href, ...also].some((prefix) => pathname.startsWith(prefix)));
          const waiting = href === "/people" ? friendRequests : 0;
          const groups = href === "/people" ? newGroups : 0;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                onClick={(event) => {
                  if (pathname === href && window.scrollY > 0) {
                    event.preventDefault();
                    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
                  }
                }}
                className={`grid h-11 w-14 place-items-center rounded-[14px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
                  current
                    ? "border-line-strong bg-lilac-tint text-lilac-tint-text"
                    : "border-transparent text-icon-idle hover:text-text-2"
                }`}
              >
                <span className="relative">
                  <Icon />
                  {waiting + groups > 0 && (
                    <span
                      aria-hidden="true"
                      data-friend-requests={waiting}
                      data-new-groups={groups}
                      className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-rose ring-2 ring-nav"
                    />
                  )}
                </span>
                <span className="sr-only">
                  {label}
                  {waiting > 0 && `, ${waiting === 1 ? "1 friend request" : `${waiting} friend requests`}`}
                  {groups > 0 && `, ${groups === 1 ? "1 new group" : `${groups} new groups`}`}
                </span>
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
  className: "size-6",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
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
