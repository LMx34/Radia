import "server-only";
import { callRpc, logError, type Db } from "@/lib/db";
import type { CommentLikes } from "./types";

// The likes on comments and replies, by comment ID: how many, whether you're
// one, and whether the post's owner is. The database gives only these, never
// who. Comments with none are left out. If they can't be loaded, every comment
// shows with no likes.
export type LikesOnComments = ReadonlyMap<string, CommentLikes>;

// The most the database takes at a time.
const MAX = 200;

export async function loadCommentLikes(
  db: Db,
  on: "comment_like_counts" | "mix_comment_like_counts",
  ids: string[],
): Promise<LikesOnComments> {
  const batches = Array.from({ length: Math.ceil(ids.length / MAX) }, (_, index) => ids.slice(index * MAX, (index + 1) * MAX));
  try {
    const rows = (await Promise.all(batches.map((comment_ids) => callRpc(db, on, { comment_ids })))).flatMap((some) => some ?? []);
    return new Map(rows.map((row) => [row.comment_id, { count: row.likes, you: row.liked_by_you, byAuthor: row.liked_by_author }]));
  } catch (error) {
    logError(error, "Loading the likes on comments failed:");
    return new Map();
  }
}
