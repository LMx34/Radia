import type { Relation } from "@/features/people/friend-requests";
import type { CommentGif } from "@/lib/gifs";

// What posts and Midweek Mix answers share about liking and commenting.

// Someone who liked or commented, or you. `name` is null for someone whose
// profile you can't see (after they've unfriended you, say).
// Stub for /feature open-reactions: replaced by the implementation.
// (`relation` only: how you're linked to them.)
export type Person = { id: string; name: string | null; photo: string | null; relation?: Relation };

export type Comment = {
  id: string;
  authorId: string;
  name: string | null; // null: someone whose profile you can't see
  photo: string | null;
  body: string;
  postedAt: number; // milliseconds since 1970
  parentId: string | null; // the original comment it replies to (null for an original comment)
  gif: CommentGif | null; // its GIF, if it has one
  pending?: boolean; // still being saved
};
