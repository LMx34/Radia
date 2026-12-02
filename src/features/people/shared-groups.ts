import "server-only";
import type { GroupSummary } from "@/features/people/groups";
import { createClient } from "@/lib/supabase/server";

// For each person, the groups you share with them (by name). The database
// only shows you your own groups and who's in them, so every group listed
// against someone is one you're both in. Call it inside <Suspense>.
export async function getSharedGroupsByPerson(): Promise<Map<string, GroupSummary[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("groups")
    .select("id, name, colour, group_members(user_id)")
    .order("name");
  if (error) console.error("Loading shared groups failed:", error.code, error.message);

  const byPerson = new Map<string, GroupSummary[]>();
  for (const group of data ?? []) {
    for (const { user_id: personId } of group.group_members) {
      const groups = byPerson.get(personId) ?? [];
      groups.push({ id: group.id, name: group.name, colour: group.colour });
      byPerson.set(personId, groups);
    }
  }
  return byPerson;
}
