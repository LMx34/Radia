"use server";

import type { FeedbackAnswers } from "./rules";

// Stub for /feature user-feedback: replaced by the implementation.
export async function sendFeedback(answers: FeedbackAnswers): Promise<{ error?: string }> {
  void answers;
  return {};
}
