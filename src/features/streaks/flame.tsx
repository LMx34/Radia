// The flame's outline, in a 24 by 28 box.
const FLAME_PATH =
  "M12 1.5c.6 3.6 3.2 5.9 5.4 8.3 2.3 2.5 4.1 5.2 4.1 8.7 0 5.2-4.2 8.5-9.5 8.5S2.5 23.7 2.5 18.5c0-3.3 1.6-5.9 3.6-7.9.3 1.9 1.2 3.2 2.6 3.8-.4-4.8 1-9.4 3.3-12.9Z";

// Shown from a streak of 2 weeks upwards.
export const MIN_STREAK_SHOWN = 2;

// A small rose flame with someone's streak inside: how many revealed weeks
// in a row they've picked a song. Nothing below 2.
export function StreakFlame({ weeks, size = "sm" }: { weeks: number | null | undefined; size?: "sm" | "md" }) {
  if (!weeks || weeks < MIN_STREAK_SHOWN) return null;
  const label = `${weeks}-week streak`;
  return (
    <span
      data-streak={weeks}
      title={label}
      // The box has the drawing's own shape (24 by 28), so the flame fills it exactly.
      className={`relative inline-block aspect-[6/7] shrink-0 ${size === "md" ? "h-[2.2rem]" : "h-[1.6rem]"}`}
    >
      <svg viewBox="0 0 24 28" aria-hidden="true" className="absolute inset-0 size-full drop-shadow-[0_0_6px_rgba(240,138,162,0.45)]">
        <defs>
          <linearGradient id="radia-streak-flame" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-rose-tint-text)" />
            <stop offset="1" stopColor="var(--color-rose)" />
          </linearGradient>
        </defs>
        <path
          d={FLAME_PATH}
          fill="url(#radia-streak-flame)"
        />
      </svg>
      {/* Centred on the round part of the flame (its centre is at 12, 18.5 in the
          drawing, 66% of the way down). text-box trims the line to the digits
          themselves, so it's the digits that are centred, not their line box. */}
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-[66%] -translate-y-1/2 text-center font-bold leading-none text-on-lilac tabular-nums [text-box:trim-both_cap_alphabetic] ${size === "md" ? "text-[0.875rem]" : "text-[0.75rem]"}`}
      >
        {weeks}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

// A tiny plain rose flame, for small text such as a group tag's streak.
export function FlameIcon({ className = "h-[0.85em] w-auto" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 28" aria-hidden="true" className={`inline-block shrink-0 ${className}`}>
      <path d={FLAME_PATH} fill="var(--color-rose)" />
    </svg>
  );
}
