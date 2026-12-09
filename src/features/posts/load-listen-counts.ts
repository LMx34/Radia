import "server-only";
import { createClient } from "@/lib/supabase/server";

// How many different people (not the poster) have played each post's
// preview, keyed by pick ID. The database works them out
// (post_listen_counts) for revealed picks you can see, as numbers only, never
// who. Worked out when the page loads, not live. If they can't be loaded,
// the map is empty and the posts simply show no pill.
export async function getListenCounts(pickIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (pickIds.length === 0) return counts;
  // The database takes at most 200 at a time, far more than a week's Feed.
  // Any past that get no pill (and a note in the log).
  const MAX = 200;
  if (pickIds.length > MAX) console.warn(`Listen counts: only the first ${MAX} of ${pickIds.length} posts`);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("post_listen_counts", { pick_ids: pickIds.slice(0, MAX) });
  if (error) {
    console.error("Loading listen counts failed:", error.code, error.message);
    return counts;
  }
  for (const row of data ?? []) counts.set(row.pick_id, row.listeners);
  return counts;
}
