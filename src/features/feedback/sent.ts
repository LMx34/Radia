import "server-only";
import { callRpc, orElse } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

// Whether you've ever sent feedback, so Home and the Feed can stop asking.
// True if it can't be told, so the button stays hidden.
export async function hasSentFeedback(): Promise<boolean> {
  const sent: boolean | null = await callRpc(await createClient(), "has_sent_feedback", undefined as never).catch(orElse(true));
  return sent ?? true;
}
