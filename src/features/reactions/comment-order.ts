import type { Comment } from "./types";

// The order comments are listed in (Lewis, 2 January 2027): most liked first,
// then oldest first. Replies aren't ordered here: they stay oldest first under
// their comment (src/lib/comment-threads.ts).
//
// The order is worked out when the comments are opened and then kept, so
// nothing moves under your finger as likes change.

type Ordered = Pick<Comment, "id" | "authorId" | "parentId" | "postedAt" | "likes">;

// The IDs of the original comments, most liked first.
export function mostLikedFirst(comments: Ordered[]): string[] {
  return comments
    .filter((comment) => comment.parentId === null)
    .sort((a, b) => (b.likes?.count ?? 0) - (a.likes?.count ?? 0) || a.postedAt - b.postedAt)
    .map((comment) => comment.id);
}

// The Feed's preview, which keeps up with new likes: most liked first too, but
// then newest first, so new comments get seen (Lewis, 2 January 2027). Yours
// since they were last opened (`opened`) stay on top until they're opened again.
export function previewOrder<C extends Ordered>(comments: C[], opened: readonly string[], youId: string): C[] {
  const before = new Set(opened);
  const isNew = (comment: C) => comment.authorId === youId && !before.has(comment.id);
  return comments
    .filter((comment) => comment.parentId === null)
    .sort(
      (a, b) =>
        Number(isNew(b)) - Number(isNew(a)) || (b.likes?.count ?? 0) - (a.likes?.count ?? 0) || b.postedAt - a.postedAt,
    );
}

// Original comments in the order they were opened in (`opened`). Any since
// then are yours, which go on top (newest first), or someone else's, which go
// at the end.
export function inOpenedOrder<C extends Ordered>(comments: C[], opened: readonly string[], youId: string): C[] {
  const places = new Map(opened.map((id, index) => [id, index]));
  const place = (comment: C) => places.get(comment.id) ?? (comment.authorId === youId ? -1 : opened.length);
  return comments
    .filter((comment) => comment.parentId === null)
    .sort((a, b) => place(a) - place(b) || (place(a) === -1 ? b.postedAt - a.postedAt : a.postedAt - b.postedAt));
}
