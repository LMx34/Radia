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

// A group's streak: how many revealed weeks in a row every member picked,
// counting only the people who were members at each reveal. Like personal
// streaks it only changes at a reveal. The database works it out
// (group_streak) and gives it only to the group's members; anyone else, or
// a failure, gets 0, which shows no flame.
export async function getGroupStreak(groupId: string): Promise<number> {
  const { previous, testEveryMinutes } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("group_streak", {
    p_group: groupId,
    latest: new Date(previous).toISOString(),
    step: testEveryMinutes ? `${testEveryMinutes} minutes` : "7 days",
  });
  if (error) {
    console.error("Loading a group streak failed:", error.code, error.message);
    return 0;
  }
  return data ?? 0;
}

// Every one of your groups' streaks, in one request (group id → streak), for
// the group tags on the Feed and profiles and your groups on People. Counted
// as getGroupStreak counts them. Empty if they couldn't be loaded, which
// shows no group streaks.
export async function getMyGroupStreaks(): Promise<Map<string, number>> {
  const streaks = new Map<string, number>();
  const { previous, testEveryMinutes } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_group_streaks", {
    latest: new Date(previous).toISOString(),
    step: testEveryMinutes ? `${testEveryMinutes} minutes` : "7 days",
  });
  if (error) {
    console.error("Loading group streaks failed:", error.code, error.message);
    return streaks;
  }
  for (const row of data ?? []) streaks.set(row.group_id, row.streak);
  return streaks;
}
