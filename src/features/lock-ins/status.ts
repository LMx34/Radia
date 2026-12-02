import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

// Who's locked in: which of your group-mates and friends have picked a song
// for the upcoming reveal. Never which song: the database answers only yes
// or no, and only about your own groups (group_lock_ins) and friends
// (friend_lock_ins). Changing your song keeps you locked in, removing it
// undoes it, and each reveal starts afresh, since nobody has a pick for the
// next one yet.
export type LockIns = {
  total: number; // everyone asked about (a group's members, or your friends)
  lockedIn: Set<string>; // those who've picked
};

// One of your groups (its page). Null if it couldn't be worked out, so the
// page can quietly leave it out.
export async function getGroupLockIns(groupId: string): Promise<LockIns | null> {
  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("group_lock_ins", {
    reveal: new Date(next).toISOString(),
    only_group: groupId,
  });
  if (error) {
    console.error("Loading who's locked in failed:", error.code, error.message);
    return null;
  }
  return tally((data ?? []).filter((row) => row.group_id === groupId));
}

// Your friends (People and Home). Null if it couldn't be worked out.
export async function getFriendLockIns(): Promise<LockIns | null> {
  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("friend_lock_ins", { reveal: new Date(next).toISOString() });
  if (error) {
    console.error("Loading which friends are locked in failed:", error.code, error.message);
    return null;
  }
  return tally(data ?? []);
}

function tally(rows: { user_id: string; locked_in: boolean }[]): LockIns {
  const lockIns: LockIns = { total: 0, lockedIn: new Set() };
  for (const row of rows) {
    lockIns.total += 1;
    if (row.locked_in) lockIns.lockedIn.add(row.user_id);
  }
  return lockIns;
}
