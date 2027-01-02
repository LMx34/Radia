import type { Author, CommentRow } from "@/lib/db";
import { gifFromColumns } from "@/lib/gifs";
import type { LikesOnComments } from "./load-comment-likes";
import type { People } from "./load-people";
import type { Comment, Person } from "./types";

// Database rows as the likes and comments on screen need them, for posts and
// Midweek Mix answers alike.

// Someone who liked something, from their ID and profile (null: a profile you
// can't see). `people` names those you aren't connected to, and says how
// everyone's linked to you.
export function toPerson(id: string, profile: Author, people?: People): Person {
  return people?.get(id) ?? { id, name: profile?.display_name ?? null, photo: profile?.avatar_url ?? null };
}

// Whoever picked a song or answered the mix, who always has a name to show.
export function toAuthor(profile: Author): { name: string; photo: string | null } {
  return { name: profile?.display_name ?? "Someone", photo: profile?.avatar_url ?? null };
}

export function toComment(row: CommentRow, people?: People, likes?: LikesOnComments): Comment {
  const { id: authorId, name, photo, relation } = toPerson(row.user_id, row.author, people);
  return {
    id: row.id,
    authorId,
    name,
    photo,
    body: row.body,
    postedAt: Date.parse(row.created_at),
    parentId: row.parent_id,
    gif: gifFromColumns(row),
    relation,
    likes: likes?.get(row.id),
  };
}
