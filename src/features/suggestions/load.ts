import { createClient } from "@/lib/supabase/server";

export type Suggestion = {
  id: string;
  name: string;
  photo: string | null;
  mutualCount: number;
  // Shares a group with you, so their profile opens (strangers' don't).
  connected: boolean;
};

// Each page view shows SUGGESTION_COUNT people and keeps the rest of the
// SUGGESTION_POOL as spares, which take the place of cleared rows.
export const SUGGESTION_COUNT = 5;
export const SUGGESTION_POOL = 10;

// "People you might know", best first, from the database (which ranks them
// by mutual friends and how active they've been, and gives back only names,
// photos and mutual friend counts). Empty if they can't be loaded, so the
// page carries on without them.
export async function getFriendSuggestions(): Promise<Suggestion[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("friend_suggestions", { max_count: SUGGESTION_POOL });
    if (error) {
      console.error("Loading friend suggestions failed:", error.code, error.message);
      return [];
    }
    const rows = data ?? [];
    if (rows.length === 0) return [];

    // Which of them share a group with you (the database only shows the
    // members of your own groups).
    const { data: mates, error: matesError } = await supabase
      .from("group_members")
      .select("user_id")
      .in(
        "user_id",
        rows.map((row) => row.user_id),
      );
    if (matesError) console.error("Loading suggested group-mates failed:", matesError.code, matesError.message);
    const groupMates = new Set((mates ?? []).map((row) => row.user_id));

    return rows.map((row) => ({
      id: row.user_id,
      name: row.display_name,
      photo: row.avatar_url ?? null,
      mutualCount: row.mutual_count,
      connected: groupMates.has(row.user_id),
    }));
  } catch (error) {
    console.error("Loading friend suggestions failed:", error);
    return [];
  }
}
