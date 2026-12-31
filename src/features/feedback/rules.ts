// Stub for /feature user-feedback: replaced by the implementation.
export const MAX_FEEDBACK_LENGTH: number = 0;

export type FeedbackAnswers = {
  enjoyment: number | null;
  ease: number | null;
  recommend: number | null;
  improvement: string;
  problem: string;
};

// Stub for /feature user-feedback: replaced by the implementation.
export function checkFeedback(input: unknown): { ok: true; answers: FeedbackAnswers } | { ok: false; error: string } {
  void input;
  return { ok: false, error: "" };
}
