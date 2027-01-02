"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { saveComment, saveLike } from "@/features/reactions/save";
import { deleteComment, logError } from "@/lib/db";
import type { CommentGif } from "@/lib/gifs";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";
import { POST, POST_COMMENT } from "./target";

// Posts a comment on a pick, or a reply to `replyTo` (the comment or reply
// tapped), as you. The database only accepts it once the pick has been
// revealed, and only on picks you can see. The person replied to and the
// pick's owner are told (see saveComment).
export async function postComment(
  pickId: string,
  text: string,
  replyTo?: string,
  gif?: CommentGif,
): Promise<{ error?: string }> {
  return saveComment(POST, pickId, text, replyTo, gif);
}

// Deletes a comment: your own, or any comment on your own pick. The
// database refuses anything else. Says whether it worked.
export async function removeComment(commentId: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(commentId)) return { ok: false };

  try {
    await deleteComment(await createClient(), commentId);
  } catch (error) {
    logError(error);
    return { ok: false };
  }

  refresh();
  return { ok: true };
}

// Likes (liked: true) or unlikes a pick, as you. Says whether it worked.
export async function setLike(pickId: string, liked: boolean): Promise<{ ok: boolean }> {
  return saveLike(POST, pickId, liked);
}

// Likes (liked: true) or unlikes a comment or reply on a pick, as you: any you can
// see, your own included. Says whether it worked. Nobody is notified.
export async function setCommentLike(commentId: string, liked: boolean): Promise<{ ok: boolean }> {
  return saveLike(POST_COMMENT, commentId, liked);
}
