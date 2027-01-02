"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MAX_FRIENDS_AT_ONCE } from "@/features/groups/friends";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";

// Adding friends straight to a group. The database checks every rule: that
// you're in the group, that they're your friends, and that they let friends
// add them.

const WENT_WRONG = "Something went wrong. Please try again.";

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// Adds the friends ticked. Only the ones really added are counted and told,
// so adding someone who's already in never tells them again.
export async function addFriendsToGroup(groupId: string, friendIds: string[]): Promise<{ added: number; error?: string }> {
  const user = await requireUser();
  if (!isUuid(groupId) || !Array.isArray(friendIds) || friendIds.length === 0 || !friendIds.every(isUuid)) {
    return { added: 0, error: WENT_WRONG };
  }
  if (friendIds.length > MAX_FRIENDS_AT_ONCE) {
    return { added: 0, error: `Please add up to ${MAX_FRIENDS_AT_ONCE} friends at a time.` };
  }

  const supabase = await createClient();
  const [{ data, error }, { data: group, error: groupError }] = await Promise.all([
    supabase.rpc("add_friends_to_group", { p_group_id: groupId, p_friend_ids: friendIds }),
    supabase.from("groups").select("name").eq("id", groupId).maybeSingle(),
  ]);
  if (error || !data) {
    console.error("Adding friends to a group failed:", error?.code, error?.message);
    return { added: 0, error: WENT_WRONG };
  }
  if (groupError) console.error("Reading a group's name failed:", groupError.code, groupError.message);

  const added = data.map((row) => row.added_id);
  if (added.length > 0) {
    const message = MESSAGES.groupAdd(user.displayName, group?.name ?? null, groupId, Date.now());
    after(() => sendNotifications(added, "group_add", message));
  }
  refresh();
  const missed = await stillOut(supabase, groupId, friendIds.filter((id) => !added.includes(id)));
  if (missed === 0) return { added: added.length };
  return {
    added: added.length,
    error:
      added.length === 0
        ? "They couldn’t be added. Try sending them the code instead."
        : `${missed === 1 ? "1 friend" : `${missed} friends`} couldn’t be added. Everyone else is in.`,
  };
}

// How many of these people aren't in the group. (Someone else may have just
// added them, which is as good as adding them yourself.)
async function stillOut(supabase: Awaited<ReturnType<typeof createClient>>, groupId: string, people: string[]): Promise<number> {
  const asked = [...new Set(people)];
  if (asked.length === 0) return 0;
  const { data, error } = await supabase.from("group_members").select("user_id").eq("group_id", groupId).in("user_id", asked);
  if (error) console.error("Checking who's in a group failed:", error.code, error.message);
  return asked.length - (data?.length ?? 0);
}

// You've opened a group a friend added you to: its "New" tag and the dot go.
export async function markGroupOpened(groupId: string): Promise<void> {
  const user = await requireUser();
  if (!isUuid(groupId)) return;
  const supabase = await createClient();
  const { error } = await supabase.from("unseen_group_adds").delete().eq("group_id", groupId).eq("user_id", user.id);
  if (error) {
    console.error("Marking a group as opened failed:", error.code, error.message);
    return;
  }
  refresh();
}

// "Friends can add me to groups" (Settings).
export async function setFriendsCanAdd(on: boolean): Promise<{ ok: boolean }> {
  await requireUser();
  if (typeof on !== "boolean") return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_preference", { key: "friendsCanAddToGroups", value: on });
  if (error) console.error("Changing who can add you to groups failed:", error.code, error.message);
  return { ok: !error };
}
