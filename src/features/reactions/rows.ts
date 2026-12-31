import type { Author, CommentRow } from "@/lib/db";
import { gifFromColumns } from "@/lib/gifs";
import type { Comment, Person } from "./types";

// Database rows as the likes and comments on screen need them, for posts and
// Midweek Mix answers alike.

// Someone who liked something, from their ID and profile (null: a profile you
// can't see).
export function toPerson(id: string, profile: Author): Person {
  return { id, name: profile?.display_name ?? null, photo: profile?.avatar_url ?? null };
}

// Whoever picked a song or answered the mix, who always has a name to show.
export function toAuthor(profile: Author): { name: string; photo: string | null } {
  return { name: profile?.display_name ?? "Someone", photo: profile?.avatar_url ?? null };
}

export function toComment(row: CommentRow): Comment {
  const { id: authorId, name, photo } = toPerson(row.user_id, row.author);
  return {
    id: row.id,
    authorId,
    name,
    photo,
    body: row.body,
    postedAt: Date.parse(row.created_at),
    parentId: row.parent_id,
    gif: gifFromColumns(row),
  };
}
