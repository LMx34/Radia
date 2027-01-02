import type { CommentRow } from "./comments";
import { DbError, many, one } from "./errors";
import { revealKey, type Author, type Db, type Row } from "./types";

export async function getPick(db: Db, id: string): Promise<Row<"picks"> | null> {
  return one("Loading a pick", await db.from("picks").select("*").eq("id", id).maybeSingle());
}

// A person's pick for one reveal. Before that reveal, only they can read it.
export async function getPickFor(db: Db, userId: string, revealAt: Date | string): Promise<Row<"picks"> | null> {
  return one(
    "Loading a pick for a reveal",
    await db.from("picks").select("*").eq("user_id", userId).eq("reveal_at", revealKey(revealAt)).maybeSingle(),
  );
}

// Every pick the caller can see for one reveal, newest first.
export async function listPicksForReveal(db: Db, revealAt: Date | string): Promise<Row<"picks">[]> {
  return many(
    "Loading a reveal's picks",
    await db.from("picks").select("*").eq("reveal_at", revealKey(revealAt)).order("created_at", { ascending: false }),
  );
}

// A person's picks the caller can see, latest reveal first.
export async function listPicksByUser(db: Db, userId: string): Promise<Row<"picks">[]> {
  return many(
    "Loading a person's picks",
    await db.from("picks").select("*").eq("user_id", userId).order("reveal_at", { ascending: false }),
  );
}

// A pick as a post shows it: with who picked it, and everyone who liked it
// (`liker` is null for someone whose profile you can't see: loadPeople in
// src/features/reactions names them).
export type PostRow = Pick<
  Row<"picks">,
  | "id"
  | "user_id"
  | "track_name"
  | "artist_name"
  | "album_name"
  | "album_art_url"
  | "album_colour"
  | "spotify_url"
  | "preview_url"
  | "music"
  | "caption"
> & { author: Author; likes: { user_id: string; liker: Author }[] };

// One reveal's posts for the Feed, in the order people first picked, each
// with its likes (newest first) and its comments (oldest first), all in one
// request.
export async function listFeedPosts(db: Db, revealAt: Date | string): Promise<(PostRow & { comments: CommentRow[] })[]> {
  return many(
    "Loading the Feed",
    await db
      .from("picks")
      .select(
        "id, user_id, track_name, artist_name, album_name, album_art_url, album_colour, spotify_url, preview_url, music, caption, author:profiles!picks_user_id_fkey(display_name, avatar_url), comments(id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height, created_at, author:profiles!comments_user_id_fkey(display_name, avatar_url)), likes(user_id, created_at, liker:profiles(display_name, avatar_url))",
      )
      .eq("reveal_at", revealKey(revealAt))
      .order("created_at", { ascending: true })
      .order("created_at", { referencedTable: "comments", ascending: true })
      .order("created_at", { referencedTable: "likes", ascending: false }),
  );
}

// One post for its own page, with its likes, newest first. Its comments are
// loaded separately (listComments), so the post still shows without them.
export async function getPost(db: Db, id: string): Promise<(PostRow & { reveal_at: string }) | null> {
  return one(
    "Loading a post",
    await db
      .from("picks")
      .select(
        "id, user_id, reveal_at, track_name, artist_name, album_name, album_art_url, album_colour, spotify_url, preview_url, music, caption, author:profiles!picks_user_id_fkey(display_name, avatar_url), likes(user_id, created_at, liker:profiles(display_name, avatar_url))",
      )
      .eq("id", id)
      .order("created_at", { referencedTable: "likes", ascending: false })
      .maybeSingle(),
  );
}

// Whose pick it is, or null if you can't see it.
export async function getPickOwner(db: Db, id: string): Promise<string | null> {
  const row = one<{ user_id: string }>("Finding whose pick it is", await db.from("picks").select("user_id").eq("id", id).maybeSingle());
  return row?.user_id ?? null;
}

// How many picks you can see that have been revealed by `now`.
export async function countRevealedPicks(db: Db, now: Date | string): Promise<number> {
  const { count, error } = await db
    .from("picks")
    .select("id", { count: "exact", head: true })
    .lte("reveal_at", revealKey(now));
  if (error) throw new DbError("Counting revealed picks", error);
  return count ?? 0;
}
