// The share of eligible accounts that have picked, as a whole-number
// percentage, or null when nobody was eligible (shown as "–").
export function pickPercent(picked: number, eligible: number): number | null {
  if (eligible <= 0) return null;
  return Math.round((picked / eligible) * 100);
}

export type ChangeTone = "better" | "worse" | "neutral";

// A KPI card's change against an earlier figure, where more is better:
// "▲ 5" (better), "▼ 7" (worse) or "No change", with `unit` after the
// number (e.g. " pts").
export function describeChange(difference: number, unit = ""): { text: string; tone: ChangeTone } {
  if (difference === 0) return { text: "No change", tone: "neutral" };
  return difference > 0
    ? { text: `▲ ${difference}${unit}`, tone: "better" }
    : { text: `▼ ${-difference}${unit}`, tone: "worse" };
}
