import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

// Streaks: how many revealed weeks in a row each person has picked a song,
// counting back from the latest reveal. They only change at a reveal, and a
// pick for the upcoming one never counts, so a streak can't give away
// whether someone has picked yet. The database works them out
// (pick_streaks) from the picks you're allowed to see, so only you and the
// people you're connected to have one. Anyone else, and anyone who didn't
// pick for the latest reveal, has none (0).
export async function getStreaks(people: string[]): Promise<Map<string, number>> {
  const streaks = new Map<string, number>();
  if (people.length === 0) return streaks;
  const { previous, testEveryMinutes } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pick_streaks", {
    people,
    latest: new Date(previous).toISOString(),
    // The time between reveals (minutes in the dev server's test mode).
    step: testEveryMinutes ? `${testEveryMinutes} minutes` : "7 days",
  });
  if (error) {
    console.error("Loading streaks failed:", error.code, error.message);
    return streaks;
  }
  for (const row of data ?? []) streaks.set(row.user_id, row.streak);
  return streaks;
}

// Stub for /feature group-streaks: replaced by the implementation.
export async function getGroupStreak(groupId: string): Promise<number> {
  void groupId;
  return 0;
}
