// The likes, listens and comments a pick has, as small icons along the
// bottom of its cover in a profile's grid of picks. A count of 0 (or a
// missing one) isn't shown, and with nothing to show there's no strip at all.
// The totals come from the post_counts database function (getPostCounts).

export type PostCounts = { likes: number; listeners: number; comments: number };

type Stat = { kind: "likes" | "listens" | "comments"; count: number };

// The counts worth showing, in the order they're drawn.
export function gridStats(counts: PostCounts | undefined): Stat[] {
  if (!counts) return [];
  const stats: Stat[] = [
    { kind: "likes", count: counts.likes },
    { kind: "listens", count: counts.listeners },
    { kind: "comments", count: counts.comments },
  ];
  return stats.filter((stat) => Number.isInteger(stat.count) && stat.count >= 1);
}

const WORDS: Record<Stat["kind"], [string, string]> = {
  likes: ["like", "likes"],
  listens: ["listen", "listens"],
  comments: ["comment", "comments"],
};

// For screen readers: "4 likes, 7 listens, 1 comment", or "" with none.
export function gridCountsLabel(counts: PostCounts | undefined): string {
  return gridStats(counts)
    .map(({ kind, count }) => `${count} ${WORDS[kind][count === 1 ? 0 : 1]}`)
    .join(", ");
}

const HEART =
  "M12 20.6c-.3 0-.6-.1-.8-.3C6.4 16.1 3 13.1 3 9.3 3 6.6 5.1 4.5 7.7 4.5c1.7 0 3.2.8 4.3 2.2 1.1-1.4 2.6-2.2 4.3-2.2 2.6 0 4.7 2.1 4.7 4.8 0 3.8-3.4 6.8-8.2 11-.2.2-.5.3-.8.3z";

function StatIcon({ kind }: { kind: Stat["kind"] }) {
  const common = { viewBox: "0 0 24 24", "aria-hidden": true, className: "size-3 shrink-0" } as const;
  if (kind === "likes") {
    return (
      <svg {...common}>
        <path d={HEART} fill="currentColor" />
      </svg>
    );
  }
  if (kind === "listens") {
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 16v-4a8 8 0 0 1 16 0v4" />
        <path d="M4 16a2 2 0 0 1 2-2h1.5v6H6a2 2 0 0 1-2-2zM20 16a2 2 0 0 0-2-2h-1.5v6H18a2 2 0 0 0 2-2z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" fill="currentColor" />
    </svg>
  );
}

// Drawn inside the cover's (relative) link. Decorative: the link's own
// screen-reader text says the same with gridCountsLabel.
export function GridCounts({ counts }: { counts: PostCounts | undefined }) {
  const stats = gridStats(counts);
  if (stats.length === 0) return null;
  return (
    <span
      aria-hidden="true"
      data-grid-counts=""
      className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-linear-to-t from-black/75 via-black/45 to-transparent px-1.5 pt-4 pb-1.5 text-[11px] leading-none font-semibold text-text tabular-nums"
    >
      {stats.map(({ kind, count }) => (
        <span key={kind} data-stat={kind} className="flex items-center gap-0.5">
          <StatIcon kind={kind} />
          {count}
        </span>
      ))}
    </span>
  );
}
