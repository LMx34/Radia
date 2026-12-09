import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { SongCounts } from "@/features/posts/song-counts";

// How many people on Radia picked the same song as each post, that week and
// before, keyed by pick ID. The database works them out (song_pick_counts)
// for revealed picks you can see, as numbers only. Worked out when the page
// loads, not live. If they can't be loaded, the map is empty and the posts
// simply show no line.
export async function getSongCounts(pickIds: string[]): Promise<Map<string, SongCounts>> {
  const counts = new Map<string, SongCounts>();
  if (pickIds.length === 0) return counts;
  // The database takes at most 200 at a time, far more than a week's Feed.
  // Any past that get no line (and a note in the log).
  const MAX = 200;
  if (pickIds.length > MAX) console.warn(`Song pick counts: only the first ${MAX} of ${pickIds.length} posts`);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("song_pick_counts", { pick_ids: pickIds.slice(0, MAX) });
  if (error) {
    console.error("Loading song pick counts failed:", error.code, error.message);
    return counts;
  }
  for (const row of data ?? []) counts.set(row.pick_id, { thisWeek: row.this_week, before: row.before });
  return counts;
}
