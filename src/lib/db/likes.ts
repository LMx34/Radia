import { done, many } from "./errors";
import type { Db, Row } from "./types";

export async function likePick(db: Db, pickId: string, userId: string): Promise<void> {
  done("Liking a pick", await db.from("likes").insert({ pick_id: pickId, user_id: userId }));
}

export async function unlikePick(db: Db, pickId: string, userId: string): Promise<void> {
  done("Unliking a pick", await db.from("likes").delete().eq("pick_id", pickId).eq("user_id", userId));
}

export async function listLikes(db: Db, pickId: string): Promise<Row<"likes">[]> {
  return many("Loading likes", await db.from("likes").select("*").eq("pick_id", pickId));
}
