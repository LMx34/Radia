import { many } from "./errors";
import { revealKey, type Author, type Db } from "./types";

// A golden record: who gave it, and the pick it's on, with who picked that
// (null where you can't see them).
export type GoldenRecordRow = { user_id: string; pick_id: string; giver: Author; pick: { author: Author } | null };

// One reveal's golden records, newest first: yours, your people's on picks you
// can see, and every one on your own pick (row-level security decides).
export async function listGoldenRecords(db: Db, revealAt: Date | string): Promise<GoldenRecordRow[]> {
  return many(
    "Loading golden records",
    await db
      .from("golden_records")
      .select(
        "user_id, pick_id, chosen_at, giver:profiles!golden_records_user_id_fkey(display_name, avatar_url), pick:picks(author:profiles!picks_user_id_fkey(display_name, avatar_url))",
      )
      .eq("reveal_at", revealKey(revealAt))
      .order("chosen_at", { ascending: false }),
  );
}
