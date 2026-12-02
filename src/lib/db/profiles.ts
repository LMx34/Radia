import { done, one } from "./errors";
import type { Db, Row, Update } from "./types";

export async function getProfile(db: Db, id: string): Promise<Row<"profiles"> | null> {
  return one("Loading a profile", await db.from("profiles").select("*").eq("id", id).maybeSingle());
}

export async function updateProfile(db: Db, id: string, changes: Update<"profiles">): Promise<void> {
  done("Updating a profile", await db.from("profiles").update(changes).eq("id", id));
}
