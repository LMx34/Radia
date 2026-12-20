"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
import { isUuid } from "@/lib/ids";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { createClient } from "@/lib/supabase/server";
import { characterCount } from "@/lib/text-length";

// Posts a comment on a pick, as you. The database only accepts it once the
// pick has been revealed, and only on picks you can see. Says what went
// wrong, if anything, so the comment box can show it (and keep your words).
// The pick's owner is then sent a notification (never you, about your own
// pick), once you've had your reply.
export async function postComment(pickId: string, text: string, replyTo?: string): Promise<{ error?: string }> {
  void replyTo; // Stub for /feature comment-replies: replaced by the implementation.
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Keep line breaks, but no more than one blank line in a row.
  const body = String(text ?? "")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  if (!isUuid(pickId)) return { error: "Something went wrong. Please refresh the page." };
  if (!body) return { error: "Please write a comment first." };
  if (characterCount(body) > MAX_COMMENT_LENGTH) {
    return { error: `Please keep comments to ${MAX_COMMENT_LENGTH} characters or fewer.` };
  }

  const supabase = await createClient();
  const { data: comment, error } = await supabase
    .from("comments")
    .insert({ pick_id: pickId, user_id: user.id, body })
    .select("id")
    .single();
  if (error) {
    if (error.code === "42501") return { error: "Comments open once this pick is revealed." };
    console.error("Adding a comment failed:", error.code, error.message);
    return { error: "We couldn’t post your comment. Please try again." };
  }

  // Whose pick it is, read with your own login (you can see it, or the
  // comment wouldn't have been saved). If that fails, the comment still
  // stands; only the notification is missed.
  const { data: pick, error: pickError } = await supabase.from("picks").select("user_id").eq("id", pickId).single();
  if (pickError) console.error("Finding whose pick was commented on failed:", pickError.code, pickError.message);
  const owner = pick?.user_id;
  if (owner && owner !== user.id && comment?.id) {
    const message = MESSAGES.comment(user.displayName, body, pickId, comment.id);
    after(() => sendNotifications([owner], "comment", message));
  }

  refresh();
  return {};
}

// Deletes a comment: your own, or any comment on your own pick. The
// database refuses anything else. Says whether it worked.
export async function removeComment(commentId: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(commentId)) return { ok: false };

  const supabase = await createClient();
  const { error } = await supabase.from("comments").delete().eq("id", commentId);
  if (error) {
    console.error("Deleting a comment failed:", error.code, error.message);
    return { ok: false };
  }

  refresh();
  return { ok: true };
}

// Likes (liked: true) or unlikes a pick, as you. The database refuses likes
// on your own pick and on picks you can't see. Says whether it worked, so
// the heart (already filled in on screen) can go back if it didn't.
export async function setLike(pickId: string, liked: boolean): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(pickId)) return { ok: false };

  const supabase = await createClient();
  const { error } = liked
    ? await supabase.from("likes").insert({ pick_id: pickId, user_id: user.id })
    : await supabase.from("likes").delete().eq("pick_id", pickId).eq("user_id", user.id);
  // Already liked (from another tab, say) is fine too.
  if (error && error.code !== "23505") {
    console.error("Saving a like failed:", error.code, error.message);
    return { ok: false };
  }

  refresh();
  return { ok: true };
}
