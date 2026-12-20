"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { addMixComment, DbError, recordMixView } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";
import { characterCount } from "@/lib/text-length";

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

// Posts a comment on a Midweek Mix answer, as you, at any time (even after
// the mix has closed). The database only accepts it on answers you can read.
// Says what went wrong, if anything, so the comment box can show it (and keep
// your words). Unlike a pick's comment, it never sends a notification.
export async function postMixComment(answerId: string, text: string, replyTo?: string): Promise<{ error?: string }> {
  void replyTo; // Stub for /feature comment-replies: replaced by the implementation.
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Keep line breaks, but no more than one blank line in a row.
  const body = String(text ?? "")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  if (!isUuid(answerId)) return { error: "Something went wrong. Please refresh the page." };
  if (!body) return { error: "Please write a comment first." };
  if (characterCount(body) > MAX_COMMENT_LENGTH) {
    return { error: `Please keep comments to ${MAX_COMMENT_LENGTH} characters or fewer.` };
  }

  try {
    await addMixComment(await createClient(), { answerId, userId: user.id, body });
  } catch (error) {
    if (error instanceof DbError && error.code === "42501") return { error: "You can’t comment on this answer." };
    console.error("Adding a Midweek Mix comment failed:", error instanceof Error ? error.message : error);
    return { error: "We couldn’t post your comment. Please try again." };
  }

  refresh();
  return {};
}
