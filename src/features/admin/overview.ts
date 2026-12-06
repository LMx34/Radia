// The share of eligible accounts that have picked, as a whole-number
// percentage, or null when nobody was eligible (shown as "–").
export function pickPercent(picked: number, eligible: number): number | null {
  if (eligible <= 0) return null;
  return Math.round((picked / eligible) * 100);
}

// Stub for /feature playback-tracking: replaced by the implementation.
export function monthChange(_thisMonth: number, _lastMonth: number): string {
  return "";
}
