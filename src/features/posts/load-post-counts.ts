import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PostCounts } from "@/features/posts/grid-counts";

// The total likes, listens and comments on each pick, keyed by pick ID, for a
// profile's grid. The database works them out (post_counts) for revealed
// picks you can see, as numbers only, never who. They're everyone's totals,
// including people you aren't connected to. If they can't be loaded, the map
// is empty and the covers simply show no counts.
export async function getPostCounts(pickIds: string[]): Promise<Map<string, PostCounts>> {
  const counts = new Map<string, PostCounts>();
  if (pickIds.length === 0) return counts;
  // The database takes at most 200 at a time: nearly four years of weekly
  // picks. Any past that show no counts (and a note in the log).
  const MAX = 200;
  if (pickIds.length > MAX) console.warn(`Post counts: only the first ${MAX} of ${pickIds.length} picks`);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("post_counts", { pick_ids: pickIds.slice(0, MAX) });
  if (error) {
    console.error("Loading post counts failed:", error.code, error.message);
    return counts;
  }
  for (const row of data ?? []) {
    counts.set(row.pick_id, { likes: row.likes, listeners: row.listeners, comments: row.comments });
  }
  return counts;
}
