import { one } from "./errors";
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

export type MixAnswerRow = Row<"mix_answers"> & { author: { display_name: string; avatar_url: string | null } | null };
export type MixCommentRow = Row<"mix_comments"> & { author: { display_name: string; avatar_url: string | null } | null };

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function listMixAnswers(db: Db, promptId: string): Promise<MixAnswerRow[]> {
  void db;
  void promptId;
  return [];
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function listMixViewedIds(db: Db, answerIds: string[]): Promise<string[]> {
  void db;
  void answerIds;
  return [];
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function listMixComments(db: Db, answerIds: string[]): Promise<MixCommentRow[]> {
  void db;
  void answerIds;
  return [];
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function addMixComment(
  db: Db,
  comment: { answerId: string; userId: string; body: string },
): Promise<void> {
  void db;
  void comment;
}

// Stub for /feature midweek-mix-view: replaced by the implementation.
export async function recordMixView(db: Db, answerId: string, userId: string): Promise<void> {
  void db;
  void answerId;
  void userId;
}
