"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { callRpc, logError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { isFeedbackAsk } from "./ask";
import { checkFeedback, type FeedbackAnswers } from "./rules";

// Postgres's code for going over a limit: 10 surveys in 24 hours.
const TOO_MANY = "54000";

// Sends the survey's answers, as you. It doesn't refresh the page: that would
// take the button on Home and the Feed away, and its open sheet (with the
// thank-you) along with it. The button refreshes once the sheet is closed.
export async function sendFeedback(answers: FeedbackAnswers): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const checked = checkFeedback(answers);
  if (!checked.ok) return { error: checked.error };

  const { enjoyment, ease, recommend, improvement, problem } = checked.answers;
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_feedback", {
    p_enjoyment: enjoyment ?? undefined,
    p_ease: ease ?? undefined,
    p_recommend: recommend ?? undefined,
    p_improvement: improvement || undefined,
    p_problem: problem || undefined,
  });
  if (error) {
    if (error.code === TOO_MANY) {
      return { error: "That’s a lot of feedback for one day, thank you! Please try again tomorrow." };
    }
    // Only the code: the rest of an error can quote what someone wrote.
    console.error("Sending feedback failed:", error.code);
    return { error: "We couldn’t send your feedback. Please try again." };
  }
  return {};
}

// Remembers on the account that the Feed has asked for feedback (ask.ts says
// what `ask` can be). Never throws: the device remembers too.
export async function saveFeedbackAsk(ask: unknown): Promise<{ saved: boolean }> {
  if (!isFeedbackAsk(ask)) return { saved: false };
  try {
    if (!(await getCurrentUser())) return { saved: false };
    await callRpc(await createClient(), "set_my_preference", { key: "feedbackAsk", value: ask });
    return { saved: true };
  } catch (error) {
    logError(error, "Saving that the Feed asked for feedback failed:");
    return { saved: false };
  }
}
