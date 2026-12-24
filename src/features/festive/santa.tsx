// A Santa inside the like heart, for the Christmas season: the heart is his
// red hat and suit, with the white fur brim across it, his face, and his
// beard filling the point. Drawn in the heart's own 24×24 box and clipped to
// the heart, so it keeps the heart's shape. Goes inside the heart's <svg>,
// in place of the plain filled heart (see LikeButton and the double-tap
// burst in src/features/posts/likes.tsx).
export function SantaHeart({ heart, clipId, className }: { heart: string; clipId: string; className?: string }) {
  return (
    <g className={className} data-santa>
      <defs>
        <clipPath id={clipId}>
          <path d={heart} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d={heart} fill="var(--color-santa-red)" />
        {/* The pompom, on the right-hand bump */}
        <circle cx="17.2" cy="6.4" r="1.5" fill="var(--color-snow)" />
        {/* His face, then the beard and moustache over its lower half */}
        <ellipse cx="12" cy="13.4" rx="3.7" ry="2.9" fill="var(--color-santa-skin)" />
        <path
          d="M6.6 13.1C7 18.6 9.6 21 12 21s5-2.4 5.4-7.9c-1 1.9-2.9 3.1-5.4 3.1s-4.4-1.2-5.4-3.1Z"
          fill="var(--color-snow)"
        />
        <path
          d="M9.4 15.1c.9-.9 1.9-.9 2.6-.2.7-.7 1.7-.7 2.6.2-.9.6-1.8.6-2.6.1-.8.5-1.7.5-2.6-.1Z"
          fill="var(--color-snow)"
        />
        <circle cx="10.6" cy="12.9" r=".55" fill="var(--color-tape-ink)" />
        <circle cx="13.4" cy="12.9" r=".55" fill="var(--color-tape-ink)" />
        {/* The fur brim of the hat */}
        <rect x="4" y="8.6" width="16" height="2.8" rx="1.4" fill="var(--color-snow)" />
      </g>
    </g>
  );
}
