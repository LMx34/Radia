"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/ids";
import { MAX_COMMENT_LENGTH } from "@/lib/pick-rules";
import { createClient } from "@/lib/supabase/server";

export type CommentFormState = { error?: string; values?: { body: string } };

// Adds a comment to a pick. The database only accepts it once the pick has
// been revealed, and only in your own name.
export async function addComment(
  _previous: CommentFormState,
  formData: FormData,
): Promise<CommentFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const pickId = String(formData.get("pickId") ?? "");
  // Keep line breaks, but no more than one blank line in a row.
  const body = String(formData.get("body") ?? "")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  const values = { body };
  if (!isUuid(pickId)) {
    return { error: "Something went wrong. Please refresh the page.", values };
  }
  if (!body) {
    return { error: "Please write a comment first.", values };
  }
  if ([...body].length > MAX_COMMENT_LENGTH) {
    return { error: `Please keep comments to ${MAX_COMMENT_LENGTH} characters or fewer.`, values };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("comments")
    .insert({ pick_id: pickId, user_id: user.id, body });
  if (error) {
    if (error.code === "42501") {
      return { error: "Comments open once this pick is revealed.", values };
    }
    console.error("Adding a comment failed:", error.code, error.message);
    return { error: "We couldn’t post your comment. Please try again.", values };
  }

  refresh();
  return {};
}

// Deletes a comment: your own, or any comment on your own pick. The
// database refuses anything else.
export async function deleteComment(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const commentId = String(formData.get("commentId") ?? "");
  if (!isUuid(commentId)) return;

  const supabase = await createClient();
  const { error } = await supabase.from("comments").delete().eq("id", commentId);
  if (error) console.error("Deleting a comment failed:", error.code, error.message);
  refresh();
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
