"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";

// "×" on a friend suggestion: that person is never suggested to you again.
// The database records it for the signed-in person only, and quietly does
// nothing for an unknown person or yourself.
export async function dismissSuggestion(userId: string): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false };
  if (typeof userId !== "string" || !isUuid(userId)) return { ok: false };

  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_friend_suggestion", { target: userId });
  if (error) {
    console.error("Dismissing a friend suggestion failed:", error.code, error.message);
    return { ok: false };
  }
  return { ok: true };
}

// Stub for /feature suggestion-requested: replaced by the implementation.
export async function requestSuggestedFriend(
  personId: string,
): Promise<{ ok: true; relation: "sent" | "friend" } | { ok: false }> {
  void personId;
  return { ok: true, relation: "sent" };
}
