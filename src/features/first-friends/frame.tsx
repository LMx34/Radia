"use client";

import { useState, type ReactNode } from "react";
import { FIRST_FRIENDS_HIDDEN_COOKIE } from "@/features/first-friends/cookie";

// A year: hiding the card lasts on this device (it also goes away by itself
// once you have a friend or a group).
const HIDE_FOR_SECONDS = 365 * 24 * 60 * 60;

// The "Add your first friends" card's frame, with its ✕ to hide it. Hiding
// it sets a cookie, so the server leaves it out from then on (on the Feed
// and Home alike), and it disappears straight away.
export function FirstFriendsFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  function hide() {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${FIRST_FRIENDS_HIDDEN_COOKIE}=1; Max-Age=${HIDE_FOR_SECONDS}; Path=/; SameSite=Lax${secure}`;
    setHidden(true);
  }

  return (
    <section
      aria-label="Add your first friends"
      data-first-friends
      className={`relative rounded-[18px] border border-line bg-surface p-5 shadow-xl shadow-black/30 motion-safe:animate-rise-in ${className}`}
    >
      <button
        type="button"
        onClick={hide}
        aria-label="Hide this"
        data-first-friends-hide
        className="absolute top-1.5 right-1.5 grid size-11 place-items-center rounded-full text-text-muted transition hover:bg-lilac/10 hover:text-text active:scale-90"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {children}
    </section>
  );
}
