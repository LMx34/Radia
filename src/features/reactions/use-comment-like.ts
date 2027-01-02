import { useOptimistic } from "react";
import type { Comment, CommentLikes } from "./types";
import { useSaveLike } from "./use-likes";

const NO_LIKES: CommentLikes = { count: 0, you: false, byAuthor: false };

export type CommentLike = CommentLikes & {
  pops: number; // how many times you've liked it here, to replay the heart's pop
  failed: boolean; // the last like or unlike couldn't be saved (for a few seconds)
  setLiked: (liked: boolean) => void;
};

// Liking one comment or reply: it changes on screen at once, saves in the
// background, and goes back if it can't be saved. You can like any, your own
// included. `isYours`: the post or answer it's on is yours, so your like on
// someone else's comment shows as "by author".
export function useCommentLike(
  comment: Comment,
  { youId, isYours, save }: { youId: string; isYours: boolean; save: (commentId: string, liked: boolean) => Promise<{ ok: boolean }> },
): CommentLike {
  const [shown, showLike] = useOptimistic(comment.likes ?? NO_LIKES, (current: CommentLikes, liked: boolean) =>
    liked === current.you
      ? current
      : {
          count: Math.max(0, current.count + (liked ? 1 : -1)),
          you: liked,
          byAuthor: isYours && comment.authorId !== youId ? liked : current.byAuthor,
        },
  );
  return { ...shown, ...useSaveLike(showLike, (liked) => save(comment.id, liked)) };
}
