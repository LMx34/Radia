// Comments as conversations, shared by the Feed and the Midweek Mix (Lewis,
// 20 December 2026): each original comment with its replies under it.
// Replies are one level deep, so a reply always answers an original comment.
// - Original comments oldest first, each with its replies oldest first.
// - A reply whose comment isn't in the list is left out: the database hides
//   a reply when you can't see the comment it answers, so this only happens
//   for a moment (a comment deleted while its replies are on screen, say).
// Nothing here imports anything, so it can run anywhere.

export type Thread<T> = { comment: T; replies: T[] };

export function threadComments<T extends { id: string; parentId: string | null; postedAt: number }>(
  comments: T[],
): Thread<T>[] {
  // Oldest first; the same time keeps the order given.
  const ordered = comments.map((comment, index) => ({ comment, index }));
  ordered.sort((a, b) => a.comment.postedAt - b.comment.postedAt || a.index - b.index);

  const threads: Thread<T>[] = [];
  const byId = new Map<string, Thread<T>>();
  for (const { comment } of ordered) {
    if (comment.parentId !== null) continue;
    const thread = { comment, replies: [] };
    threads.push(thread);
    byId.set(comment.id, thread);
  }
  for (const { comment } of ordered) {
    if (comment.parentId === null) continue;
    byId.get(comment.parentId)?.replies.push(comment);
  }
  return threads;
}
