// The share of eligible accounts that have picked, as a whole-number
// percentage, or null when nobody was eligible (shown as "–").
export function pickPercent(picked: number, eligible: number): number | null {
  if (eligible <= 0) return null;
  return Math.round((picked / eligible) * 100);
}
