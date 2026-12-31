import { ZONE } from "./dates";
import { orNothing } from "./numbers";

// The admin centre's Feedback page: its figures, and how they're written.
// Pure; they're loaded in ./data/feedback.ts.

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

// `count` is how many people answered the question.
export type RatingSummary = { average: number | null; count: number };

export type Feedback = {
  responses: number;
  enjoyment: RatingSummary;
  ease: RatingSummary;
  recommend: RatingSummary;
  latest: FeedbackResponse[]; // newest first, at most 500
};

// To one decimal place, half up (4.35 is "4.4", where toFixed alone gives
// "4.3"), e.g. "4.0"; "–" when nobody has answered.
export function describeAverage(average: number | null): string {
  return orNothing(average, (number) => (Math.round(number * 10) / 10).toFixed(1));
}

// When a response was sent, in Brisbane, e.g. "31 Dec 2026, 1:05 am".
const SENT_AT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: ZONE,
});
export function describeSentAt(sentAt: string): string {
  return SENT_AT.format(Date.parse(sentAt));
}
