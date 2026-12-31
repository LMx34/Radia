import "server-only";
import type { CommentTarget, LikeTarget } from "@/features/reactions/targets";
import { addMixComment, getMixAnswerOwner, getMixComment, likeMixAnswer, unlikeMixAnswer } from "@/lib/db";

// A Midweek Mix answer, as something to like and comment on. Its owner isn't
// told about comments, only whoever is replied to, whose notification opens
// the stories at that answer.
export const MIX_ANSWER: CommentTarget & LikeTarget = {
  name: "a Midweek Mix answer",
  refused: "You can’t comment on this answer.",
  findComment: getMixComment,
  add: (db, answerId, comment) => addMixComment(db, { answerId, ...comment }),
  findOwner: getMixAnswerOwner,
  link: (_answerId, owner) => (owner ? `/mix?person=${owner}` : null),
  like: likeMixAnswer,
  unlike: unlikeMixAnswer,
};
