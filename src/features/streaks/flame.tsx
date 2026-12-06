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
      className={`relative inline-grid shrink-0 place-items-center ${size === "md" ? "h-8 w-7" : "h-6 w-5"}`}
    >
      <svg viewBox="0 0 24 28" aria-hidden="true" className="absolute inset-0 size-full drop-shadow-[0_0_6px_rgba(240,138,162,0.45)]">
        <defs>
          <linearGradient id="radia-streak-flame" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-rose-tint-text)" />
            <stop offset="1" stopColor="var(--color-rose)" />
          </linearGradient>
        </defs>
        <path
          d="M12 1.5c.6 3.6 3.2 5.9 5.4 8.3 2.3 2.5 4.1 5.2 4.1 8.7 0 5.2-4.2 8.5-9.5 8.5S2.5 23.7 2.5 18.5c0-3.3 1.6-5.9 3.6-7.9.3 1.9 1.2 3.2 2.6 3.8-.4-4.8 1-9.4 3.3-12.9Z"
          fill="url(#radia-streak-flame)"
        />
      </svg>
      <span
        aria-hidden="true"
        className={`relative mt-[0.35em] font-bold leading-none text-on-lilac tabular-nums ${size === "md" ? "text-[0.8125rem]" : "text-[0.6875rem]"}`}
      >
        {weeks}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
