// Shared by the tests for viewing the Midweek Mix's answers (run 4): answers
// as the rack sees them, and the rows the database gives back.
import type { RackAnswer, RackCd } from "@/features/mix/rack";
import type { MixAnswerRow, MixCommentRow } from "@/lib/db/mix";
import { ANSWER_ID, answerRow, PROMPT, songData } from "./answer-kit";
import { testUser } from "../support/user";

export const HOUR = 3_600_000;
// 16 December 2026, 00:00 in Brisbane (Tuesday 15th 14:00 UTC), plus hours.
export const BASE = Date.parse("2026-12-15T14:00:00Z");
export const at = (hours: number) => BASE + hours * HOUR;

export const uuid = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

// A rack answer. `who` names the answerer ("You" answers are `mine`).
export function rackAnswer(id: string, changes: Partial<RackAnswer> = {}): RackAnswer {
  return {
    id,
    userId: `user-${id}`,
    name: id,
    photo: null,
    trackId: `track-${id}`,
    title: `Song ${id}`,
    artist: "Artist",
    albumArt: null,
    explicit: false,
    createdAt: at(1),
    mine: false,
    viewed: false,
    ...changes,
  };
}

export const ids = (answers: RackAnswer[]) => answers.map((answer) => answer.id);
export const shape = (cds: RackCd[]) => cds.map((cd) => ({ key: cd.key, state: cd.state, answers: ids(cd.answers) }));

export function cd(key: string, state: RackCd["state"], answers: RackAnswer[]): RackCd {
  return { key, state, answers };
}

// A stored answer with its author embedded, as listMixAnswers gives it.
export function answerWithAuthor(
  id: string,
  userId: string,
  name: string | null,
  changes: Partial<MixAnswerRow> = {},
): MixAnswerRow {
  return {
    ...answerRow({ id, user_id: userId }),
    author: name === null ? null : { display_name: name, avatar_url: `${userId}/face.jpg` },
    ...changes,
  };
}

export function commentWithAuthor(
  id: string,
  answerId: string,
  userId: string,
  name: string | null,
  createdAt: string,
  body = "Great pick",
  parentId: string | null = null,
): MixCommentRow {
  // parent_id: which comment a reply answers (null for an original comment).
  return {
    id,
    answer_id: answerId,
    user_id: userId,
    parent_id: parentId,
    body,
    created_at: createdAt,
    author: name === null ? null : { display_name: name, avatar_url: `${userId}/face.jpg` },
  } as MixCommentRow;
}

export { ANSWER_ID, PROMPT, songData, testUser };
