// Stub for /feature user-feedback: replaced by the implementation.
export type FeedbackResponse = {
  id: string;
  userId: string;
  name: string;
  sentAt: string;
  enjoyment: number | null;
  ease: number | null;
  recommend: number | null;
  improvement: string | null;
  problem: string | null;
};

export type RatingSummary = { average: number | null; count: number };

export type Feedback = {
  responses: number;
  enjoyment: RatingSummary;
  ease: RatingSummary;
  recommend: RatingSummary;
  latest: FeedbackResponse[];
};

// Stub for /feature user-feedback: replaced by the implementation.
export function describeAverage(average: number | null): string {
  void average;
  return "";
}
