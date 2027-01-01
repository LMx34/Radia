import "server-only";
import type { ActivityRange } from "./range";

// Each grid is [hour][weekday]: 24 rows of 7, Monday first, with how many
// different people visited, first picked their song, or answered the Midweek
// Mix. visitsSince is the first recorded Brisbane day, or null before there is one.
export type UsageHeatmap = { visits: number[][]; picks: number[][]; mix: number[][]; visitsSince: string | null };

// Stub for /feature usage-heatmap: replaced by the implementation.
export async function loadUsageHeatmap(range: ActivityRange): Promise<UsageHeatmap> {
  void range;
  return { visits: [], picks: [], mix: [], visitsSince: null };
}
