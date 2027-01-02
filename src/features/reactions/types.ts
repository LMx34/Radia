import type { Relation } from "@/features/people/friend-requests";
import type { CommentGif } from "@/lib/gifs";

// What posts and Midweek Mix answers share about liking and commenting.

// Someone who liked or commented, or you. `name` is null for someone who
// couldn't be looked up, and `relation` (their link to you) is left out then.
export type Person = { id: string; name: string | null; photo: string | null; relation?: Relation };

// A comment's likes: how many, whether you're one of them, and whether the
// owner of the post or answer is (never for their own comment).
export type CommentLikes = { count: number; you: boolean; byAuthor: boolean };

export type Comment = {
  id: string;
  authorId: string;
  name: string | null; // null: someone who couldn't be looked up
  photo: string | null;
  body: string;
  postedAt: number; // milliseconds since 1970
  parentId: string | null; // the original comment it replies to (null for an original comment)
  gif: CommentGif | null; // its GIF, if it has one
  relation?: Relation; // the writer's link to you (left out if it isn't known)
  likes?: CommentLikes; // left out: none
  pending?: boolean; // still being saved
};
