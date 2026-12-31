import { characterCount } from "@/lib/text-length";

// The feedback survey's questions, and which answers can be sent. Pure, so the
// survey, its server action and the admin centre all use them. The database
// checks the same limits again (send_feedback).

export const MAX_FEEDBACK_LENGTH = 1000;

export type FeedbackAnswers = {
  enjoyment: number | null;
  ease: number | null;
  recommend: number | null;
  improvement: string;
  problem: string;
};

export const NO_ANSWERS: FeedbackAnswers = { enjoyment: null, ease: null, recommend: null, improvement: "", problem: "" };

// `from` and `to` are the ends of each scale, and `low` and `high` their meaning.
export const RATING_QUESTIONS = [
  { key: "enjoyment", question: "How much are you enjoying Radia?", from: 1, to: 5, low: "Not much", high: "Love it" },
  { key: "ease", question: "How easy is Radia to use?", from: 1, to: 5, low: "Confusing", high: "Very easy" },
  { key: "recommend", question: "How likely are you to invite a friend?", from: 0, to: 10, low: "Not likely", high: "Very likely" },
] as const;

export const TEXT_QUESTIONS = [
  { key: "improvement", question: "What one thing would you add or change?" },
  { key: "problem", question: "Has anything been broken or annoying?" },
] as const;

// Whether anything has been answered. 0 is an answer; blank text isn't.
export function hasAnswer(answers: FeedbackAnswers): boolean {
  return (
    RATING_QUESTIONS.some(({ key }) => answers[key] !== null) || TEXT_QUESTIONS.some(({ key }) => answers[key].trim() !== "")
  );
}

// Checks answers that could be anything (a server action can be called with
// whatever someone likes), and gives them back with their text trimmed.
export function checkFeedback(input: unknown): { ok: true; answers: FeedbackAnswers } | { ok: false; error: string } {
  const invalid = { ok: false, error: "Something’s not right with those answers. Please try again." } as const;
  if (typeof input !== "object" || input === null) return invalid;
  const given = input as Record<string, unknown>;

  const answers = { ...NO_ANSWERS };
  for (const { key, from, to } of RATING_QUESTIONS) {
    const rating = given[key];
    if (rating === null) continue;
    if (typeof rating !== "number" || !Number.isInteger(rating) || rating < from || rating > to) return invalid;
    answers[key] = rating;
  }
  for (const { key } of TEXT_QUESTIONS) {
    const text = given[key];
    if (typeof text !== "string") return invalid;
    answers[key] = text.trim();
    if (characterCount(answers[key]) > MAX_FEEDBACK_LENGTH) {
      return { ok: false, error: `Please keep each answer to ${MAX_FEEDBACK_LENGTH.toLocaleString("en-GB")} characters or fewer.` };
    }
  }

  if (!hasAnswer(answers)) return { ok: false, error: "Please answer at least one question." };
  return { ok: true, answers };
}
