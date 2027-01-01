import { useId } from "react";

// The golden record's mark: a plain outlined record, or with `gold`, a gold
// one. Decorative: what it's on says what it means.
export function RecordIcon({ gold, className = "size-6" }: { gold: boolean; className?: string }) {
  const metal = useId();
  if (!gold) {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3" />
        <path d="M6.4 11.2a5.7 5.7 0 0 1 4.8-4.8M17.6 12.8a5.7 5.7 0 0 1-4.8 4.8" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-gold-light)" />
          <stop offset="0.5" stopColor="var(--color-gold)" />
          <stop offset="1" stopColor="var(--color-gold-deep)" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="10" fill={`url(#${metal})`} />
      <g fill="none" stroke="var(--color-on-gold)" strokeOpacity="0.5" strokeWidth="0.9">
        <circle cx="12" cy="12" r="7.9" />
        <circle cx="12" cy="12" r="5.9" />
      </g>
      <circle cx="12" cy="12" r="3.6" fill="var(--color-on-gold)" />
      <circle cx="12" cy="12" r="1.1" fill="var(--color-gold-light)" />
      <path d="M5.6 9.6a6.9 6.9 0 0 1 4-4" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
