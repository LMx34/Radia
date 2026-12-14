"use server";

import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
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

// "Add friend" on a suggestion. The database sends the request exactly as
// "Add friend" anywhere else does, and records that it came from a
// suggestion (for the admin centre's counts). The answer is how you're now
// linked: "sent", or "friend" if they'd already asked you. The other person
// hears about it as they would from any "Add friend": a friend request, or
// "request accepted" when they'd asked first. Which requests were waiting is
// read from the database before the step, so tapping again never notifies
// twice. The page's data isn't refreshed: the list keeps its own rows for
// this page view.
export async function requestSuggestedFriend(
  personId: string,
): Promise<{ ok: true; relation: "sent" | "friend" } | { ok: false }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false };
  if (typeof personId !== "string" || !isUuid(personId)) return { ok: false };

  const supabase = await createClient();
  const { data: waiting, error: readError } = await supabase
    .from("friend_requests")
    .select("from_id")
    .or(`and(from_id.eq.${personId},to_id.eq.${user.id}),and(from_id.eq.${user.id},to_id.eq.${personId})`);
  if (readError) console.error("Reading friend requests failed:", readError.code, readError.message);
  const known = !readError;
  const theyAsked = (waiting ?? []).some((request) => request.from_id === personId);
  const youAsked = (waiting ?? []).some((request) => request.from_id === user.id);

  const { data, error } = await supabase.rpc("request_friend_from_suggestion", { p_person_id: personId });
  if (error) {
    console.error("Sending a friend request from a suggestion failed:", error.code, error.message);
    return { ok: false };
  }
  if (data !== "sent" && data !== "friend") {
    console.error("Sending a friend request from a suggestion gave an unexpected answer:", data);
    return { ok: false };
  }

  if (known && data === "sent" && !youAsked) {
    after(() => sendNotifications([personId], "friend_request", MESSAGES.friendRequest(user.displayName, user.id)));
  } else if (known && data === "friend" && theyAsked) {
    after(() => sendNotifications([personId], "request_accepted", MESSAGES.requestAccepted(user.displayName, user.id)));
  }
  return { ok: true, relation: data };
}
