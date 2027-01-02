import "server-only";
import { MESSAGES } from "@/features/notifications/server";
import type { CommentTarget, LikeTarget } from "@/features/reactions/targets";
import { addComment, getComment, getPickOwner, likeComment, likePick, unlikeComment, unlikePick } from "@/lib/db";

// A pick, as something to like and comment on. Its owner is told about every
// comment on it.
export const POST: CommentTarget & LikeTarget = {
  name: "a post",
  refused: "Comments open once this pick is revealed.",
  findComment: getComment,
  add: (db, pickId, comment) => addComment(db, { pickId, ...comment }),
  findOwner: getPickOwner,
  link: (pickId) => `/posts/${pickId}`,
  ownerMessage: MESSAGES.comment,
  like: likePick,
  unlike: unlikePick,
};

// A comment or reply on a pick, as something to like.
export const POST_COMMENT: LikeTarget = { name: "a comment on a post", like: likeComment, unlike: unlikeComment };
