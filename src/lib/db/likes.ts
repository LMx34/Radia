import { done, many } from "./errors";
import type { Db, Row } from "./types";

export async function likePick(db: Db, pickId: string, userId: string): Promise<void> {
  done("Liking a pick", await db.from("likes").insert({ pick_id: pickId, user_id: userId }));
}

export async function unlikePick(db: Db, pickId: string, userId: string): Promise<void> {
  done("Unliking a pick", await db.from("likes").delete().eq("pick_id", pickId).eq("user_id", userId));
}

// Likes on comments and replies, on posts and in the Midweek Mix.
export async function likeComment(db: Db, commentId: string, userId: string): Promise<void> {
  done("Liking a comment", await db.from("comment_likes").insert({ comment_id: commentId, user_id: userId }));
}

export async function unlikeComment(db: Db, commentId: string, userId: string): Promise<void> {
  done("Unliking a comment", await db.from("comment_likes").delete().eq("comment_id", commentId).eq("user_id", userId));
}

export async function likeMixComment(db: Db, commentId: string, userId: string): Promise<void> {
  done("Liking a Midweek Mix comment", await db.from("mix_comment_likes").insert({ comment_id: commentId, user_id: userId }));
}

export async function unlikeMixComment(db: Db, commentId: string, userId: string): Promise<void> {
  done("Unliking a Midweek Mix comment", await db.from("mix_comment_likes").delete().eq("comment_id", commentId).eq("user_id", userId));
}

export async function listLikes(db: Db, pickId: string): Promise<Row<"likes">[]> {
  return many("Loading likes", await db.from("likes").select("*").eq("pick_id", pickId));
}
