"use client";

import type { FeedbackAnswers } from "./rules";

// Stub for /feature user-feedback: replaced by the implementation.
export function Survey(props: {
  answers: FeedbackAnswers;
  onChange: (answers: FeedbackAnswers) => void;
  onSend: () => void;
  sending: boolean;
  error?: string;
}) {
  void props;
  return null;
}
