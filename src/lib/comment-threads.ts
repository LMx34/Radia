// Stub for /feature comment-replies: replaced by the implementation.
export function threadComments<T extends { id: string; parentId: string | null; postedAt: number }>(
  comments: T[],
): { comment: T; replies: T[] }[] {
  void comments;
  return [];
}
