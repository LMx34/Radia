import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

// Who's locked in: which members of your groups have picked a song for the
// upcoming reveal. Never which song: the database answers only yes or no,
// and only for the groups you're in (group_lock_ins). Changing your song
// keeps you locked in, removing it undoes it, and each reveal starts afresh,
// since nobody has a pick for the next one yet.
export type LockIns = {
  members: number; // everyone in the group
  lockedIn: Set<string>; // the people who've picked
};

// By group: one group (its page), or all of yours (Home). Null if it
// couldn't be worked out, so the page can quietly leave it out.
export async function getLockIns(onlyGroup?: string): Promise<Map<string, LockIns> | null> {
  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("group_lock_ins", {
    reveal: new Date(next).toISOString(),
    ...(onlyGroup ? { only_group: onlyGroup } : {}),
  });
  if (error) {
    console.error("Loading who's locked in failed:", error.code, error.message);
    return null;
  }
  const groups = new Map<string, LockIns>();
  for (const row of data ?? []) {
    const group = groups.get(row.group_id) ?? { members: 0, lockedIn: new Set<string>() };
    group.members += 1;
    if (row.locked_in) group.lockedIn.add(row.user_id);
    groups.set(row.group_id, group);
  }
  return groups;
}
