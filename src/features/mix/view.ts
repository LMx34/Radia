// Stub for /feature midweek-mix-answer: replaced by the implementation.
export type MixView = "empty" | "answer" | "answered" | "missed";

// Stub for /feature midweek-mix-answer: replaced by the implementation.
export function mixView(
  prompt: { opens_at: string | null; closes_at: string | null } | null,
  answered: boolean,
  now: number,
): MixView {
  void prompt;
  void answered;
  void now;
  return undefined as unknown as MixView;
}
