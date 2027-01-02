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

// The same while they're closed (the Feed's preview), following every like as
// it arrives. Yours since they were last opened (`opened`) are left out, so
// inOpenedOrder() keeps them on top until they're opened again.
export function whileClosed(comments: Ordered[], opened: readonly string[], youId: string): string[] {
  const before = new Set(opened);
  return mostLikedFirst(comments.filter((comment) => before.has(comment.id) || comment.authorId !== youId));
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
