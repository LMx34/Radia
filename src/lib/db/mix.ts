import { done, many, one } from "./errors";
import { callRpc } from "./rpc";
import type { Db, Row } from "./types";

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

// Someone connected to you who has answered a prompt: who they are, and
// nothing about what they chose.
export type MixAnswerer = { person_id: string; person_name: string; person_photo: string | null };

// One person's answer to one prompt, or null if they haven't answered it.
// With the signed-in person's client, the database only gives back answers
// they may read, so this is for their own.
export async function getMyMixAnswer(db: Db, promptId: string, userId: string): Promise<Row<"mix_answers"> | null> {
  return one(
    "Loading your Midweek Mix answer",
    await db.from("mix_answers").select("*").eq("prompt_id", promptId).eq("user_id", userId).maybeSingle(),
  );
}

// Your people who have answered a prompt, earliest answer first: ID, name and
// photo only (the mix_answerers database function, which never gives out
// songs or captions, and works before you've answered).
export async function listMixAnswerers(db: Db, promptId: string): Promise<MixAnswerer[]> {
  // (The generated types call the photo a string; it's null for people
  // without one.)
  return (await callRpc(db, "mix_answerers", { p_prompt_id: promptId })) ?? [];
}

// An answer or a comment with who wrote it: their name and photo (null if the
// database doesn't let you see them).
type Author = { display_name: string; avatar_url: string | null } | null;
export type MixAnswerRow = Row<"mix_answers"> & { author: Author };
export type MixCommentRow = Row<"mix_comments"> & { author: Author };

// Everything readable of a prompt's answers, oldest first, each with its
// author's name and photo. With the signed-in person's client the database
// decides what's readable: yours always, your people's once you've answered
// or the prompt has closed.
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

export async function addMixComment(
  db: Db,
  comment: {
    answerId: string;
    userId: string;
    body: string;
    gif?: { gif_id: string; gif_title: string | null; gif_width: number; gif_height: number } | null;
  },
): Promise<void> {
  done(
    "Adding a Midweek Mix comment",
    await db
      .from("mix_comments")
      .insert({ answer_id: comment.answerId, user_id: comment.userId, body: comment.body, ...(comment.gif ?? {}) }),
  );
}

// Notes that you've been shown an answer. Already noted is fine.
export async function recordMixView(db: Db, answerId: string, userId: string): Promise<void> {
  const { error } = await db.from("mix_views").insert({ answer_id: answerId, user_id: userId });
  if (error && error.code !== "23505") done("Recording a Midweek Mix view", { error });
}
