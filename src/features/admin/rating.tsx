import type { LATENCY_TARGETS_MS } from "@/config";
import type { LatencyRating } from "./latency";

// The latency rating as a word with a colour (the word is always there, so
// the colour is never the only clue). Lilac for the best, rose for the worst.
const LOOKS: Record<LatencyRating, { label: string; className: string }> = {
  excellent: { label: "Excellent", className: "bg-lilac-tint text-lilac" },
  good: { label: "Good", className: "bg-lilac-tint text-text" },
  okay: { label: "Okay", className: "bg-rose-tint text-rose-tint-text" },
  bad: { label: "Bad", className: "bg-rose-tint text-rose" },
  "no-data": { label: "Not enough data yet", className: "bg-surface-raised text-text-muted" },
};

export function RatingBadge({ rating }: { rating: LatencyRating }) {
  const { label, className } = LOOKS[rating];
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${className}`}>{label}</span>;
}

export const LATENCY_ACTION_NAMES: Record<keyof typeof LATENCY_TARGETS_MS, string> = {
  "song-search": "Song search",
  "people-search": "Friend search",
  "preview-start": "Preview start",
  "page-lcp": "Page load",
};
