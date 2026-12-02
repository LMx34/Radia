import { many, one } from "./errors";
import { revealKey, type Db, type Row } from "./types";

export async function getPick(db: Db, id: string): Promise<Row<"picks"> | null> {
  return one("Loading a pick", await db.from("picks").select("*").eq("id", id).maybeSingle());
}

// A person's pick for one reveal. Before that reveal, only they can read it.
export async function getPickFor(db: Db, userId: string, revealAt: Date | string): Promise<Row<"picks"> | null> {
  return one(
    "Loading a pick for a reveal",
    await db.from("picks").select("*").eq("user_id", userId).eq("reveal_at", revealKey(revealAt)).maybeSingle(),
  );
}

// Every pick the caller can see for one reveal, newest first.
export async function listPicksForReveal(db: Db, revealAt: Date | string): Promise<Row<"picks">[]> {
  return many(
    "Loading a reveal's picks",
    await db.from("picks").select("*").eq("reveal_at", revealKey(revealAt)).order("created_at", { ascending: false }),
  );
}

// A person's picks the caller can see, latest reveal first.
export async function listPicksByUser(db: Db, userId: string): Promise<Row<"picks">[]> {
  return many(
    "Loading a person's picks",
    await db.from("picks").select("*").eq("user_id", userId).order("reveal_at", { ascending: false }),
  );
}
