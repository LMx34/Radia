import "server-only";
import type { Preferences } from "@/features/first-run/preferences";
import { getProfile, orElse } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { nextFeedbackAsk } from "./ask";
import { hasSentFeedback } from "./sent";

// Whether the Feed should ask this person for feedback now: what to save once
// they've answered, or null not to ask. Whatever can't be loaded means not
// asking, as they may have answered already.
export async function loadFeedbackAsk(userId: string, latestReveal: number, preferences: Preferences | null): Promise<string | null> {
  if (!preferences) return null;
  return nextFeedbackAsk({
    preferences,
    latestReveal,
    createdAt: async () => (await getProfile(await createClient(), userId).catch(orElse(null)))?.created_at ?? null,
    hasSent: hasSentFeedback,
  });
}
