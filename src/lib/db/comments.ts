import { done, many, one } from "./errors";
import type { Author, Db, Row } from "./types";

// The columns that hold a comment's GIF.
export type GifColumns = { gif_id: string; gif_title: string | null; gif_width: number; gif_height: number };

// A comment to save. `parentId` is the original comment it replies to (left
// out for an original comment).
export type NewComment = { userId: string; body: string; parentId?: string; gif?: GifColumns | null };

// A comment as people see it, with who wrote it (null if the database
// doesn't let you see them).
export type CommentRow = Pick<
  Row<"comments">,
  "id" | "user_id" | "parent_id" | "body" | "gif_id" | "gif_title" | "gif_width" | "gif_height" | "created_at"
> & { author: Author };

// The comment someone is replying to: whose it is, and the original comment
// it's under (null if it's one itself).
export type RepliedRow = Pick<Row<"comments">, "id" | "user_id" | "parent_id">;

// The columns shared by every kind of comment, from a comment to save.
export function commentColumns({ userId, body, parentId, gif }: NewComment) {
  return { user_id: userId, body, ...(parentId ? { parent_id: parentId } : {}), ...(gif ?? {}) };
}

// A pick's comments, oldest first, each with its author.
export async function listComments(db: Db, pickId: string): Promise<CommentRow[]> {
  return many(
    "Loading comments",
    await db
      .from("comments")
      .select(
        "id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height, created_at, author:profiles!comments_user_id_fkey(display_name, avatar_url)",
      )
      .eq("pick_id", pickId)
      .order("created_at", { ascending: true }),
  );
}

// One of a pick's comments, or null if it's gone (or you can't see it).
export async function getComment(db: Db, pickId: string, id: string): Promise<RepliedRow | null> {
  return one(
    "Finding a comment",
    await db.from("comments").select("id, user_id, parent_id").eq("id", id).eq("pick_id", pickId).maybeSingle(),
  );
}

// Saves a comment on a pick, and gives its ID.
export async function addComment(db: Db, { pickId, ...comment }: NewComment & { pickId: string }): Promise<string | null> {
  const row = one<{ id: string }>(
    "Adding a comment",
    await db.from("comments").insert({ pick_id: pickId, ...commentColumns(comment) }).select("id").single(),
  );
  return row?.id ?? null;
}

export async function deleteComment(db: Db, id: string): Promise<void> {
  done("Deleting a comment", await db.from("comments").delete().eq("id", id));
}
