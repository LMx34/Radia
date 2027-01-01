import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { brisbaneDay } from "../dates";
import { loadRows } from "./call";
import { firstDayOf, type ActivityRange } from "./range";

// Each grid is [hour][weekday]: 24 rows of 7, Monday first, with how many
// different people visited, first picked their song, or answered the Midweek
// Mix. visitsSince is the first recorded Brisbane day, or null before there is one.
export type UsageHeatmap = { visits: number[][]; picks: number[][]; mix: number[][]; visitsSince: string | null };

const emptyGrid = () => Array.from({ length: 24 }, () => Array<number>(7).fill(0));

// Loaded apart from loadOverview, so if it can't be loaded the rest of the
// Overview still shows.
export async function loadUsageHeatmap(range: ActivityRange): Promise<UsageHeatmap> {
  const db = await createClient();
  const { now } = await getRevealTimes();
  const today = brisbaneDay(now);
  // A null start means all time, whatever the generated types say.
  const rows = await loadRows(db, "the usage heatmap", "admin_usage_heatmap", { p_from: firstDayOf(range, today) as string, p_to: today });

  const heatmap: UsageHeatmap = {
    visits: emptyGrid(),
    picks: emptyGrid(),
    mix: emptyGrid(),
    visitsSince: (rows[0]?.visits_since as string | null | undefined) ?? null,
  };
  for (const row of rows) {
    heatmap.visits[row.hour][row.weekday - 1] = row.visitors;
    heatmap.picks[row.hour][row.weekday - 1] = row.pickers;
    heatmap.mix[row.hour][row.weekday - 1] = row.mix_answerers;
  }
  return heatmap;
}
