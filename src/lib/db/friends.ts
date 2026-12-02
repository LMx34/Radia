import { many } from "./errors";
import type { Db } from "./types";

// The ids of a person's friends. Friendships are stored once each way.
export async function listFriendIds(db: Db, userId: string): Promise<string[]> {
  const rows = many("Loading friends", await db.from("friendships").select("friend_id").eq("user_id", userId));
  return rows.map((row) => row.friend_id);
}
