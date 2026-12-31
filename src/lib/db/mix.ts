import { commentColumns, type NewComment, type RepliedRow } from "./comments";
import { done, many, one } from "./errors";
import type { Author, Db, Row } from "./types";

// The current Midweek Mix prompt: the readable one with the latest opens_at,
// or null if none has opened yet. The database never lets anyone read a
// prompt before it opens, so this needs no clock of its own. It's chosen by
// opens_at alone, so it stays current after it closes, until the next one
// opens.
export async function getCurrentMixPrompt(db: Db): Promise<Row<"mix_prompts"> | null> {
  return one(
    "Loading the current Midweek Mix",
    await db.from("mix_prompts").select("*").order("opens_at", { ascending: false }).limit(1).maybeSingle(),
  );
}

// One person's answer to one prompt, or null if they haven't answered it.
// With the signed-in person's client, the database only gives back answers
// they may read, so this is for their own.
export async function getMyMixAnswer(db: Db, promptId: string, userId: string): Promise<Row<"mix_answers"> | null> {
  return one(
    "Loading your Midweek Mix answer",
    await db.from("mix_answers").select("*").eq("prompt_id", promptId).eq("user_id", userId).maybeSingle(),
  );
}

// An answer, a comment or a like with who it's from.
export type MixAnswerRow = Row<"mix_answers"> & { author: Author };
export type MixCommentRow = Row<"mix_comments"> & { author: Author };

// Everything readable of a prompt's answers, oldest first, each with its
// author's name and photo. With the signed-in person's client the database
// decides what's readable: yours always, your people's once the prompt has
// opened.
export async function listMixAnswers(db: Db, promptId: string): Promise<MixAnswerRow[]> {
  return many(
    "Loading the Midweek Mix answers",
    await db
      .from("mix_answers")
      .select("*, author:profiles!mix_answers_user_id_fkey(display_name, avatar_url)")
      .eq("prompt_id", promptId)
      .order("created_at", { ascending: true }),
  );
}

// Which of these answers you've viewed (your own views are the only ones you
// can read).
export async function listMixViewedIds(db: Db, answerIds: string[]): Promise<string[]> {
  if (answerIds.length === 0) return [];
  const rows = many(
    "Loading which Midweek Mix answers you've viewed",
    await db.from("mix_views").select("answer_id").in("answer_id", answerIds),
  );
  return rows.map((row) => row.answer_id);
}

// The comments on these answers, oldest first, each with its author.
export async function listMixComments(db: Db, answerIds: string[]): Promise<MixCommentRow[]> {
  if (answerIds.length === 0) return [];
  return many(
    "Loading Midweek Mix comments",
    await db
      .from("mix_comments")
      .select("*, author:profiles!mix_comments_user_id_fkey(display_name, avatar_url)")
      .in("answer_id", answerIds)
      .order("created_at", { ascending: true }),
  );
}

export type MixLikeRow = Row<"mix_likes"> & { author: Author };

// The likes on these answers that you may read, newest first, each with who
// liked it (null for someone whose profile you can't see).
export async function listMixLikes(db: Db, answerIds: string[]): Promise<MixLikeRow[]> {
  if (answerIds.length === 0) return [];
  return many(
    "Loading Midweek Mix likes",
    await db
      .from("mix_likes")
      .select("*, author:profiles!mix_likes_user_id_fkey(display_name, avatar_url)")
      .in("answer_id", answerIds)
      .order("created_at", { ascending: false }),
  );
}

// Whose answer it is, or null if you can't see it.
export async function getMixAnswerOwner(db: Db, answerId: string): Promise<string | null> {
  const row = one<{ user_id: string }>(
    "Finding whose Midweek Mix answer it is",
    await db.from("mix_answers").select("user_id").eq("id", answerId).maybeSingle(),
  );
  return row?.user_id ?? null;
}

// One of an answer's comments, or null if it's gone (or you can't see it).
export async function getMixComment(db: Db, answerId: string, id: string): Promise<RepliedRow | null> {
  return one(
    "Finding a Midweek Mix comment",
    await db.from("mix_comments").select("id, user_id, parent_id").eq("id", id).eq("answer_id", answerId).maybeSingle(),
  );
}

// Saves a comment on an answer, and gives its ID.
export async function addMixComment(
  db: Db,
  { answerId, ...comment }: NewComment & { answerId: string },
): Promise<string | null> {
  const row = one<{ id: string }>(
    "Adding a Midweek Mix comment",
    await db.from("mix_comments").insert({ answer_id: answerId, ...commentColumns(comment) }).select("id").single(),
  );
  return row?.id ?? null;
}

export async function likeMixAnswer(db: Db, answerId: string, userId: string): Promise<void> {
  done("Liking a Midweek Mix answer", await db.from("mix_likes").insert({ answer_id: answerId, user_id: userId }));
}

export async function unlikeMixAnswer(db: Db, answerId: string, userId: string): Promise<void> {
  done("Unliking a Midweek Mix answer", await db.from("mix_likes").delete().eq("answer_id", answerId).eq("user_id", userId));
}

// Notes that you've been shown an answer. Already noted is fine.
export async function recordMixView(db: Db, answerId: string, userId: string): Promise<void> {
  const { error } = await db.from("mix_views").insert({ answer_id: answerId, user_id: userId });
  if (error && error.code !== "23505") done("Recording a Midweek Mix view", { error });
}
