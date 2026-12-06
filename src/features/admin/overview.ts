// The share of eligible accounts that have picked, as a whole-number
// percentage, or null when nobody was eligible (shown as "–").
export function pickPercent(picked: number, eligible: number): number | null {
  if (eligible <= 0) return null;
  return Math.round((picked / eligible) * 100);
}

// This month's playbacks against last month's: "▲ 5", "▼ 7" or
// "same as last month".
export function monthChange(thisMonth: number, lastMonth: number): string {
  const difference = thisMonth - lastMonth;
  if (difference === 0) return "same as last month";
  return difference > 0 ? `▲ ${difference}` : `▼ ${-difference}`;
}
