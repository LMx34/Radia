import "server-only";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { callRpc, DbError, logError, type RepliedRow } from "@/lib/db";
import { GIF_NOT_VALID, NOTHING_TO_POST, gifColumns, type CommentGif } from "@/lib/gifs";
import { isUuid } from "@/lib/ids";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { characterCount } from "@/lib/text-length";
import type { CommentTarget, LikeTarget } from "./targets";

// Saving likes and comments, on anything that can have them (targets.ts).
// The server actions in posts/ and mix/ are thin functions over these.

const COULDNT_POST = "We couldn’t post your comment. Please try again.";
const COMMENT_GONE = "That comment has been deleted.";

// Postgres's error codes.
const REFUSED = "42501"; // by row-level security
const ALREADY_THERE = "23505";
const PARENT_GONE = "23503"; // the row it points to doesn't exist

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : null);

// Posts a comment, as you. The database only accepts it where you may
// comment. Says what went wrong, if anything, so the comment box can show it
// (and keep your words).
//
// With `replyTo` (the comment or reply tapped), it's a reply (Lewis, 20
// December 2026): filed under the thread's original comment, as replies are
// one level deep.
//
// Once you've had your answer, the person replied to is told, and so is the
// owner if the target tells them (posts do, the mix doesn't), unless they're
// the one replied to. Nobody gets two, and never about their own comment.
// Everyone is looked up with your own login. Someone who can no longer see
// what you replied on (they've left the group they saw it through, say) isn't
// told, nor is anyone when that can't be checked.
export async function saveComment(
  target: CommentTarget,
  id: string,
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
  if (!isUuid(id)) return { error: "Something went wrong. Please refresh the page." };
  // A GIF (Lewis, 21 December 2026), with words or on its own.
  const gifFields = gif ? gifColumns(gif) : null;
  if (gif && !gifFields) return { error: GIF_NOT_VALID };
  if (!body && !gifFields) return { error: NOTHING_TO_POST };
  if (characterCount(body) > MAX_COMMENT_LENGTH) {
    return { error: `Please keep comments to ${MAX_COMMENT_LENGTH} characters or fewer.` };
  }

  const db = await createClient();

  // The comment tapped, which you can see, or it's been deleted.
  let replied: RepliedRow | null = null;
  if (replyTo !== undefined) {
    if (!isUuid(replyTo)) return { error: COMMENT_GONE };
    try {
      replied = await target.findComment(db, id, replyTo);
    } catch (error) {
      logError(error, `Finding the comment replied to on ${target.name} failed`);
      return { error: COULDNT_POST };
    }
    if (!replied) return { error: COMMENT_GONE };
  }

  let commentId: string | null;
  try {
    commentId = await target.add(db, id, {
      userId: user.id,
      body,
      parentId: replied ? (replied.parent_id ?? replied.id) : undefined,
      gif: gifFields,
    });
  } catch (error) {
    // The comment replied to was deleted between finding it and saving.
    if (replied && codeOf(error) === PARENT_GONE) return { error: COMMENT_GONE };
    if (codeOf(error) === REFUSED) return { error: target.refused };
    logError(error, `Adding a comment on ${target.name} failed`);
    return { error: COULDNT_POST };
  }

  const repliedTo = replied && replied.user_id !== user.id ? replied.user_id : null;
  if (commentId && (repliedTo || target.ownerMessage)) {
    // If the owner can't be found, the comment still stands; only what
    // depends on them is missed.
    const owner = await target.findOwner(db, id).catch((error: unknown) => {
      logError(error, `Finding the owner of ${target.name} failed`);
      return null;
    });
    // A GIF on its own is told as "GIF".
    const said = body || "GIF";
    const link = target.link(id, owner);
    if (repliedTo && owner && link) {
      const message = MESSAGES.reply(user.displayName, said, link, commentId);
      after(async () => {
        if (await canStillSee(repliedTo, owner)) await sendNotifications([repliedTo], "comment", message);
      });
    }
    if (target.ownerMessage && owner && owner !== user.id && owner !== repliedTo) {
      const message = target.ownerMessage(user.displayName, said, id, commentId);
      after(() => sendNotifications([owner], "comment", message));
    }
  }

  refresh();
  return {};
}

// Whether someone can still see what `owner` posts. Only the server may ask
// about other people.
async function canStillSee(viewer: string, owner: string): Promise<boolean> {
  try {
    return (await callRpc(createAdminClient(), "can_see_posts_of", { p_viewer: viewer, p_owner: owner })) === true;
  } catch (error) {
    logError(error, "Checking whether someone can still see a post failed");
    return false;
  }
}

// Likes (liked: true) or unlikes something, as you. The database refuses
// likes on your own things and on things you can't see. Says whether it
// worked, so the heart (already filled in on screen) can go back if it
// didn't. Nobody is notified.
export async function saveLike(target: LikeTarget, id: string, liked: boolean): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(id)) return { ok: false };

  const db = await createClient();
  try {
    await (liked ? target.like(db, id, user.id) : target.unlike(db, id, user.id));
  } catch (error) {
    // Already liked (from another tab, say) is fine too.
    if (codeOf(error) !== ALREADY_THERE) {
      logError(error, `Saving a like on ${target.name} failed`);
      return { ok: false };
    }
  }

  refresh();
  return { ok: true };
}
