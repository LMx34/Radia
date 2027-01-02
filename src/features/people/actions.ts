"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getCurrentUser } from "@/features/auth/current-user";
import { cleanCode, isCode } from "@/features/codes/codes";
import { isRelation, type Relation } from "@/features/people/friend-requests";
import { MAX_GROUP_NAME_LENGTH } from "@/features/people/groups";
import { isUuid } from "@/lib/ids";
import { MESSAGES, sendNotifications } from "@/features/notifications/server";
import { createClient } from "@/lib/supabase/server";
import { characterCount } from "@/lib/text-length";

// Friends and groups. The database checks every rule (codes, who may remove
// whom, and so on); these just pass on what was asked and explain problems.

export type CodeFormState = { error?: string; values?: { code: string } };
export type GroupFormState = { error?: string; values?: { name: string } };
export type FriendButtonState = { relation: Relation; error?: string };

const WRONG_SHAPE = "Codes have 8 letters and numbers, like K7MP-3QXR.";
const WENT_WRONG = "Something went wrong. Please try again.";

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// "Add a friend" (or the button on an /add/ invite page): you and the code's
// owner become friends straight away. Then you see their profile.
export async function addFriendWithCode(
  _previous: CodeFormState,
  formData: FormData,
): Promise<CodeFormState> {
  await requireUser();
  const typed = String(formData.get("code") ?? "").trim();
  const values = { code: typed };
  const code = cleanCode(typed);
  if (!isCode(code)) return { error: WRONG_SHAPE, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_friend", { p_code: code });
  const result = data?.[0];
  if (error || !result) {
    console.error("Adding a friend failed:", error?.code, error?.message);
    return { error: WENT_WRONG, values };
  }
  if (result.status === "added" || result.status === "already") {
    redirect(`/people/${result.target_id}`);
  }
  if (result.status === "yourself") {
    return { error: "That’s your own code! Share it so friends can add you.", values };
  }
  if (result.status === "group_code") {
    return { error: "That’s a group’s code. Use “Join a group” instead.", values };
  }
  return { error: "That code doesn’t match anyone. Check it and try again.", values };
}

// "Join a group" (or the button on a /join/ invite page). Then you see the
// group's page.
export async function joinGroupWithCode(
  _previous: CodeFormState,
  formData: FormData,
): Promise<CodeFormState> {
  await requireUser();
  const typed = String(formData.get("code") ?? "").trim();
  const values = { code: typed };
  const code = cleanCode(typed);
  if (!isCode(code)) return { error: WRONG_SHAPE, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_group", { p_code: code });
  const result = data?.[0];
  if (error || !result) {
    console.error("Joining a group failed:", error?.code, error?.message);
    return { error: WENT_WRONG, values };
  }
  if (result.status === "joined" || result.status === "already") {
    redirect(`/groups/${result.target_id}`);
  }
  if (result.status === "person_code") {
    return { error: "That’s someone’s personal code. Use “Add a friend” instead.", values };
  }
  return { error: "That code doesn’t match a group. Check it and try again.", values };
}

// "Create a group": you're its first member, and it gets a code to share. Its
// page opens with the list of friends to add already up.
export async function createGroup(
  _previous: GroupFormState,
  formData: FormData,
): Promise<GroupFormState> {
  await requireUser();
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  const values = { name };
  if (!name) return { error: "Please give your group a name.", values };
  if (characterCount(name) > MAX_GROUP_NAME_LENGTH) {
    return { error: `Please keep the name to ${MAX_GROUP_NAME_LENGTH} characters or fewer.`, values };
  }

  const supabase = await createClient();
  const { data: groupId, error } = await supabase.rpc("create_group", { p_name: name });
  if (error || !groupId) {
    console.error("Creating a group failed:", error?.code, error?.message);
    return { error: WENT_WRONG, values };
  }
  redirect(`/groups/${groupId}?add=1`);
}

// A new personal code. The old one (and its QR code) stops working; existing
// friends stay friends.
export async function newPersonalCode(): Promise<void> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("new_personal_code");
  if (error) console.error("Making a new personal code failed:", error.code, error.message);
  refresh();
}

// What each friend-request button asks the database to do.
const FRIEND_REQUEST_STEPS = {
  ask: "send_friend_request", // "Add friend"
  cancel: "cancel_friend_request", // "Requested": take it back
  accept: "accept_friend_request",
  decline: "decline_friend_request",
} as const;

// The buttons next to a person, in search results, friend requests and on
// profiles. The database answers with how you're now linked, so the button
// changes straight away, and the rest of the page (and the dot on the
// planet icon) refreshes. The other person gets a notification when you ask
// them, or when you say yes to them (sent after the page has its answer).
export async function changeFriendRequest(
  previous: FriendButtonState,
  formData: FormData,
): Promise<FriendButtonState> {
  const user = await requireUser();
  const personId = String(formData.get("personId") ?? "");
  const step = String(formData.get("step") ?? "");
  if (!isUuid(personId) || !Object.hasOwn(FRIEND_REQUEST_STEPS, step)) {
    return { relation: previous.relation, error: "That didn’t work. Please try again." };
  }

  const supabase = await createClient();

  // Which requests between you were waiting before this step, read from the
  // database, never from what the browser says the button showed. Only a
  // real change is announced, so pressing (or forging) a button over and
  // over can't send someone the same notification again and again:
  //   - "sent" means a new request only if you hadn't already asked them;
  //   - "friend" means you've just said yes only if they'd asked you.
  // If this can't be read, nobody is notified, but the step still happens.
  let theyAsked = false;
  let youAsked = false;
  let known = false;
  if (step === "accept" || step === "ask") {
    const { data: waiting, error: readError } = await supabase
      .from("friend_requests")
      .select("from_id")
      .or(`and(from_id.eq.${personId},to_id.eq.${user.id}),and(from_id.eq.${user.id},to_id.eq.${personId})`);
    theyAsked = (waiting ?? []).some((request) => request.from_id === personId);
    youAsked = (waiting ?? []).some((request) => request.from_id === user.id);
    known = !readError;
    if (readError) console.error("Reading friend requests failed:", readError.code, readError.message);
  }

  const { data, error } = await supabase.rpc(
    FRIEND_REQUEST_STEPS[step as keyof typeof FRIEND_REQUEST_STEPS],
    { p_person_id: personId },
  );
  if (error || !isRelation(data)) {
    console.error("Changing a friend request failed:", error?.code, error?.message);
    return { relation: previous.relation, error: "That didn’t work. Please try again." };
  }

  // Asking (when they hadn't asked you first) sends a friend request. Saying
  // yes (Accept, or asking someone who'd already asked you) makes you
  // friends, which they hear about too.
  if (known && step === "ask" && data === "sent" && !youAsked) {
    after(() => sendNotifications([personId], "friend_request", MESSAGES.friendRequest(user.displayName, user.id)));
  } else if (known && theyAsked && data === "friend") {
    after(() =>
      sendNotifications([personId], "request_accepted", MESSAGES.requestAccepted(user.displayName, user.id)),
    );
  }
  refresh();
  return { relation: data };
}

// Unfriends someone, for both of you.
export async function removeFriend(formData: FormData): Promise<void> {
  await requireUser();
  const friendId = String(formData.get("friendId") ?? "");
  if (!isUuid(friendId)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_friend", { p_friend_id: friendId });
  if (error) {
    console.error("Removing a friend failed:", error.code, error.message);
    return;
  }
  redirect("/people");
}

// Leaves a group. If you were the last one in it, it's deleted.
export async function leaveGroup(formData: FormData): Promise<void> {
  await requireUser();
  const groupId = String(formData.get("groupId") ?? "");
  if (!isUuid(groupId)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("leave_group", { p_group_id: groupId });
  if (error) {
    console.error("Leaving a group failed:", error.code, error.message);
    return;
  }
  redirect("/people");
}

// The group's creator takes someone out of it.
export async function removeGroupMember(formData: FormData): Promise<void> {
  await requireUser();
  const groupId = String(formData.get("groupId") ?? "");
  const memberId = String(formData.get("memberId") ?? "");
  if (!isUuid(groupId) || !isUuid(memberId)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_group_member", {
    p_group_id: groupId,
    p_member_id: memberId,
  });
  if (error) console.error("Removing a group member failed:", error.code, error.message);
  refresh();
}

// The group's creator replaces its code (if it leaks, say). Everyone already
// in the group stays in it.
export async function newGroupCode(formData: FormData): Promise<void> {
  await requireUser();
  const groupId = String(formData.get("groupId") ?? "");
  if (!isUuid(groupId)) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("new_group_code", { p_group_id: groupId });
  if (error) console.error("Making a new group code failed:", error.code, error.message);
  refresh();
}
