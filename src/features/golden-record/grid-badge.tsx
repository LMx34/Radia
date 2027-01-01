import { RecordIcon } from "./record-icon";

// A small gold record in the top-right corner of a cover in a profile's grid,
// for a pick that got at least one, with the number beside it from two up.
// Drawn inside the cover's (relative) link. Decorative: the link's own
// screen-reader text says the same with goldenRecordsLabel.
export function GoldenGridBadge({ count }: { count: number | undefined }) {
  if (!count || count < 1) return null;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-full bg-black/65 p-0.5 text-[11px] leading-none font-semibold text-gold-light tabular-nums backdrop-blur-sm ${count > 1 ? "pr-1.5" : ""}`}
    >
      <RecordIcon gold className="size-[18px]" />
      {count > 1 && count}
    </span>
  );
}
