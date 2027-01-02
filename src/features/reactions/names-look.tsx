"use client";

import { useEffect, useState } from "react";

// For previews only, while the look of people who aren't your friends is being
// chosen: a small switch between "+ Add" and a coloured name, remembered on
// this device. Never on the live site. To be removed with the look not chosen.
const KEY = "radia:names-look";
const LOOKS = { add: "+ Add", colour: "Colour" } as const;
type Look = keyof typeof LOOKS;

export function NamesLookSwitch() {
  const [look, setLook] = useState<Look>("add");

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      // Private browsing, say: "+ Add".
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows
    if (saved === "colour") setLook("colour");
  }, []);

  useEffect(() => {
    document.documentElement.dataset.names = look;
  }, [look]);

  function choose(next: Look) {
    setLook(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // It still changes for now.
    }
  }

  return (
    <div className="fixed right-3 bottom-[calc(max(env(safe-area-inset-bottom),0.75rem)+4rem)] z-40 flex items-center gap-1 rounded-full border border-line-strong bg-surface p-1 text-xs font-semibold shadow-lg">
      <span className="pl-2 text-text-muted">Not friends:</span>
      {(Object.keys(LOOKS) as Look[]).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={look === one}
          onClick={() => choose(one)}
          className={`min-h-9 rounded-full px-3 ${look === one ? "bg-lilac text-on-lilac" : "text-text"}`}
        >
          {LOOKS[one]}
        </button>
      ))}
    </div>
  );
}
