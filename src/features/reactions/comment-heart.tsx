import { HEART } from "./heart-shape";
import { HeartIcon } from "./heart";
import type { CommentLike } from "./use-comment-like";
import { LIKE_NOT_SAVED } from "./use-likes";

// Liking comments and replies, on posts and in the Midweek Mix (Lewis, 2
// January 2027): a small heart at the right of each with the number beside it
// (nothing at 0). Who liked it is never shown, except "♥ by author" when it
// was the person whose song or answer it's on. Nobody is notified.

export function CommentHeart({ name, like }: { name: string; like: CommentLike }) {
  const { count, you, pops, setLiked } = like;
  return (
    <button
      type="button"
      data-part="comment-like"
      aria-pressed={you}
      aria-label={`Like ${name}’s comment${count > 0 ? ` (${count} ${count === 1 ? "like" : "likes"})` : ""}`}
      onClick={() => setLiked(!you)}
      className="flex h-11 w-12 shrink-0 items-center gap-1 rounded-full pl-2.5 text-xs text-text-muted tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lilac"
    >
      <HeartIcon liked={you} pops={pops} size="size-4" idle="text-text-muted hover:text-text" className="shrink-0" />
      {count > 0 && count}
    </button>
  );
}

// Beside "Reply": "♥ by author", and a note for a few seconds if your like
// couldn't be saved.
export function CommentLikeNotes({ like }: { like: CommentLike }) {
  return (
    <>
      {like.byAuthor && (
        <span data-part="by-author" className="inline-flex items-center gap-1 text-xs text-text-muted">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3 text-rose">
            <path d={HEART} fill="currentColor" />
          </svg>
          <span className="sr-only">Liked </span>by author
        </span>
      )}
      {like.failed && (
        <span role="status" className="text-xs text-rose-tint-text">
          {LIKE_NOT_SAVED}
        </span>
      )}
    </>
  );
}
