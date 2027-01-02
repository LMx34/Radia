"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { saveComment, saveLike } from "@/features/reactions/save";
import { recordMixView } from "@/lib/db";
import type { CommentGif } from "@/lib/gifs";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";
import { MIX_ANSWER, MIX_COMMENT } from "./target";

// Notes that the player has shown you an answer, so its CD turns from
// rainbow to silver. Already noted is fine. It never refreshes the page: the
// rack keeps track of what you've seen while you're in the pop-out.
export async function markMixViewed(answerId: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(answerId)) return { ok: false };

  try {
    await recordMixView(await createClient(), answerId, user.id);
    return { ok: true };
  } catch (error) {
    console.error("Recording a Midweek Mix view failed:", error instanceof Error ? error.message : error);
    return { ok: false };
  }
}

// Posts a comment on a Midweek Mix answer, or a reply to `replyTo` (the
// comment or reply tapped), as you, at any time (even after the mix has
// closed). The database only accepts it on answers you can read. Unlike on a
// post, only the person replied to is told (see saveComment).
export async function postMixComment(
  answerId: string,
  text: string,
  replyTo?: string,
  gif?: CommentGif,
): Promise<{ error?: string }> {
  return saveComment(MIX_ANSWER, answerId, text, replyTo, gif);
}

// Likes (liked: true) or unlikes a comment or reply on a Midweek Mix answer, as you: any you can
// see, your own included. Says whether it worked. Nobody is notified.
export async function setMixCommentLike(commentId: string, liked: boolean): Promise<{ ok: boolean }> {
  return saveLike(MIX_COMMENT, commentId, liked);
}
