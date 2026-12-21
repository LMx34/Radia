"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { addMixComment, DbError, recordMixView } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";
import { characterCount } from "@/lib/text-length";
import { GIF_NOT_VALID, NOTHING_TO_POST, gifColumns, type CommentGif } from "@/lib/gifs";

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
//
// With `replyTo` (the comment or reply tapped), it's a reply (Lewis, 20
// December 2026): filed under the thread's original comment, as replies are
// one level deep. Only the person replied to is told ("Sam replied to your
// comment: …"), never you about your own reply, and the notification opens
// the stories at that answer. Everyone is looked up with your own login.
export async function postMixComment(
  answerId: string,
  text: string,
  replyTo?: string,
  gif?: CommentGif,
): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Keep line breaks, but no more than one blank line in a row.
  const body = String(text ?? "")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  if (!isUuid(answerId)) return { error: "Something went wrong. Please refresh the page." };
  // A GIF (Lewis, 21 December 2026), with words or on its own.
  const gifFields = gif ? gifColumns(gif) : null;
  if (gif && !gifFields) return { error: GIF_NOT_VALID };
  if (!body && !gifFields) return { error: NOTHING_TO_POST };
  if (characterCount(body) > MAX_COMMENT_LENGTH) {
    return { error: `Please keep comments to ${MAX_COMMENT_LENGTH} characters or fewer.` };
  }

  if (replyTo !== undefined) return postMixReply(user, answerId, body, replyTo, gifFields);

  try {
    await addMixComment(await createClient(), { answerId, userId: user.id, body, gif: gifFields });
  } catch (error) {
    if (error instanceof DbError && error.code === "42501") return { error: CANT_COMMENT };
    console.error("Adding a Midweek Mix comment failed:", error instanceof Error ? error.message : error);
    return { error: COULDNT_POST };
  }

  refresh();
  return {};
}

const CANT_COMMENT = "You can’t comment on this answer.";
const COULDNT_POST = "We couldn’t post your comment. Please try again.";
const COMMENT_GONE = "That comment has been deleted.";

async function postMixReply(
  user: { id: string; displayName: string },
  answerId: string,
  body: string,
  replyTo: string,
  gifFields: ReturnType<typeof gifColumns>,
): Promise<{ error?: string }> {
  if (!isUuid(replyTo)) return { error: COMMENT_GONE };
  const supabase = await createClient();

  // The comment tapped (which you can see, or it's been deleted), and the
  // original comment of its thread.
  const { data: tapped, error: tappedError } = await supabase
    .from("mix_comments")
    .select("id, user_id, parent_id")
    .eq("id", replyTo)
    .eq("answer_id", answerId)
    .maybeSingle();
  if (tappedError) {
    console.error("Finding the Midweek Mix comment replied to failed:", tappedError.code, tappedError.message);
    return { error: COULDNT_POST };
  }
  if (!tapped) return { error: COMMENT_GONE };

  const { data: reply, error } = await supabase
    .from("mix_comments")
    .insert({ answer_id: answerId, user_id: user.id, body, parent_id: tapped.parent_id ?? tapped.id, ...(gifFields ?? {}) })
    .select("id")
    .single();
  if (error) {
    // The comment replied to was deleted between finding it and saving.
    if (error.code === "23503") return { error: COMMENT_GONE };
    if (error.code === "42501") return { error: CANT_COMMENT };
    console.error("Adding a Midweek Mix reply failed:", error.code, error.message);
    return { error: COULDNT_POST };
  }

  // Whose answer it is, for the notification's link to the stories. If that
  // can't be read, the reply still stands; only the notification is missed.
  if (tapped.user_id !== user.id && reply?.id) {
    const { data: answer, error: answerError } = await supabase
      .from("mix_answers")
      .select("user_id")
      .eq("id", answerId)
      .maybeSingle();
    if (answerError) console.error("Finding whose answer was replied on failed:", answerError.code, answerError.message);
    if (answer?.user_id) {
      const message = MESSAGES.reply(user.displayName, body || "GIF", `/mix?person=${answer.user_id}`, reply.id);
      const to = tapped.user_id;
      after(() => sendNotifications([to], "comment", message));
    }
  }

  refresh();
  return {};
}
