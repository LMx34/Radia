import { GOLDEN_RECORD_FROM } from "@/config";
import type { Preferences } from "@/features/first-run/preferences";

// When the Feed asks for feedback, as the step after "Meet the golden record"
// (ask-gate.tsx). Pure. It asks each account that joined before the first
// golden record reveal once, whether or not they've sent feedback before, then
// once more after the next reveal if they still haven't sent any.
//
// Where an account is up to is `feedbackAsk` in its preferences:
//   a reveal's time  asked once, during that reveal's week;
//   "done"           asked twice, so never again.
// Anything else counts as not asked yet.
export const ASKED_TWICE = "done";

// What `feedbackAsk` becomes once this ask is answered, or null if it isn't
// time to ask. `createdAt` and `hasSent` are only looked up if they matter.
export async function nextFeedbackAsk({
  preferences,
  latestReveal,
  createdAt,
  hasSent,
}: {
  preferences: Preferences;
  latestReveal: number;
  createdAt: () => Promise<string | null>;
  hasSent: () => Promise<boolean>;
}): Promise<string | null> {
  const from = Date.parse(GOLDEN_RECORD_FROM);
  const asked = preferences.feedbackAsk;
  if (latestReveal < from || asked === ASKED_TWICE) return null;

  if (isRevealTime(asked)) {
    return Date.parse(asked) < latestReveal && !(await hasSent()) ? ASKED_TWICE : null;
  }
  const joined = await createdAt();
  return joined !== null && Date.parse(joined) < from ? new Date(latestReveal).toISOString() : null;
}

// The same, once this device's own note of the last answer is counted too, as
// the account may not have been saved. An earlier week's note means this is
// the second time, which is only for people who haven't sent any.
export function askOnDevice(ask: string | null, noted: string | null, hasSent: boolean): string | null {
  if (ask === null || noted === ask || noted === ASKED_TWICE) return null;
  if (ask === ASKED_TWICE || !isRevealTime(noted)) return ask;
  return hasSent ? null : ASKED_TWICE;
}

// Whether something (a server action can be called with anything) can be
// saved as `feedbackAsk`.
export function isFeedbackAsk(value: unknown): value is string {
  return value === ASKED_TWICE || isRevealTime(value);
}

function isRevealTime(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) && !Number.isNaN(Date.parse(value));
}
