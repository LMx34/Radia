// Spotify's "explicit" mark, beside a song's title: a small rounded "E" in
// muted lilac (the picker's songs and the posts). Screen readers hear
// "Explicit". It's information only: nothing is hidden or filtered.
export function ExplicitBadge({ className = "" }: { className?: string }) {
  return (
    <span
      title="Explicit"
      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-lilac-tint text-[10px] leading-none font-bold text-lilac-tint-text ${className}`}
    >
      <span aria-hidden="true">E</span>
      <span className="sr-only">Explicit</span>
    </span>
  );
}
