import type { LATENCY_TARGETS_MS } from "@/config";
import type { LatencyRating } from "./latency";

// The latency rating as a status chip: an icon in the status colour and the
// word (so colour is never the only clue). Green for excellent and good,
// amber for okay, red for bad, grey when there isn't enough data.
const LOOKS: Record<LatencyRating, { label: string; icon: string; dot: string }> = {
  excellent: { label: "Excellent", icon: "✓", dot: "bg-admin-good text-white" },
  good: { label: "Good", icon: "✓", dot: "bg-admin-good text-white" },
  okay: { label: "Okay", icon: "!", dot: "bg-admin-warning text-[#0b0b0b]" },
  bad: { label: "Bad", icon: "✕", dot: "bg-admin-critical text-white" },
  "no-data": { label: "Not enough data", icon: "–", dot: "bg-admin-axis text-admin-text" },
};

export function RatingBadge({ rating }: { rating: LatencyRating }) {
  const { label, icon, dot } = LOOKS[rating];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-admin-border bg-admin-raised py-0.5 pr-2.5 pl-1 text-xs font-semibold whitespace-nowrap text-admin-text">
      <span aria-hidden="true" className={`grid size-4 place-items-center rounded-full text-[10px] leading-none font-bold ${dot}`}>
        {icon}
      </span>
      {label}
    </span>
  );
}

export const LATENCY_ACTION_NAMES: Record<keyof typeof LATENCY_TARGETS_MS, string> = {
  "song-search": "Song search",
  "people-search": "Friend search",
  "preview-start": "Preview start",
  "page-lcp": "Page load",
};
