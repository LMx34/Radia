import { done, many } from "./errors";
import type { Db, Row } from "./types";

// A pick's comments, oldest first.
export async function listComments(db: Db, pickId: string): Promise<Row<"comments">[]> {
  return many(
    "Loading comments",
    await db.from("comments").select("*").eq("pick_id", pickId).order("created_at", { ascending: true }),
  );
}

export async function addComment(
  db: Db,
  comment: { pickId: string; userId: string; body: string },
): Promise<void> {
  done(
    "Adding a comment",
    await db.from("comments").insert({ pick_id: comment.pickId, user_id: comment.userId, body: comment.body }),
  );
}

export async function deleteComment(db: Db, id: string): Promise<void> {
  done("Deleting a comment", await db.from("comments").delete().eq("id", id));
}
