import type { PushMessage } from "@/features/notifications/server";
import type { Db, NewComment, RepliedRow } from "@/lib/db";

// What can be liked and commented on: posts (src/features/posts/target.ts)
// and Midweek Mix answers (src/features/mix/target.ts). Each says how it
// differs, and save.ts does everything they have in common. Every function is
// given the signed-in person's own client, so the database's rules apply.

export interface CommentTarget {
  // What it's called in the server's log, e.g. "a post".
  name: string;
  // What the comment box says when the database's rules refuse the comment.
  refused: string;
  // The comment tapped to reply to, or null if it's gone.
  findComment(db: Db, id: string, commentId: string): Promise<RepliedRow | null>;
  // Saves the comment, and gives its ID.
  add(db: Db, id: string, comment: NewComment): Promise<string | null>;
  // Whose post or answer it is.
  findOwner(db: Db, id: string): Promise<string | null>;
  // Where a reply's notification leads. Null (it needs the owner, who
  // couldn't be found) sends none.
  link(id: string, owner: string | null): string | null;
  // What the owner is told about a comment. Left out: they're told nothing.
  ownerMessage?(from: string, said: string, id: string, commentId: string): PushMessage;
}

export interface LikeTarget {
  name: string;
  like(db: Db, id: string, userId: string): Promise<void>;
  unlike(db: Db, id: string, userId: string): Promise<void>;
}
