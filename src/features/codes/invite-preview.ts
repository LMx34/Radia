// What a Radia link's preview card says in iMessage, WhatsApp and the like.
// An invite link's card names only the person or group the code belongs to,
// as sign-up does: never photos, member counts or songs. A code that's been
// replaced, or was never right, gets a general invitation instead. No
// imports, so the unit tests can load it directly.

export const SHARE_DESCRIPTION = "Pick a song every week. See your friends’ picks on Sunday at 1pm.";

export type InvitePreview = { kind: "person" | "group"; name: string } | null;

// The heading in parts, so the card can pick out the name in rose.
export type HeadingPart = { text: string; name?: boolean };

export function inviteHeading(invite: InvitePreview): HeadingPart[] {
  if (!invite) return [{ text: "You’ve been invited to Radia" }];
  if (invite.kind === "group") return [{ text: "Join " }, { text: invite.name, name: true }, { text: " on Radia" }];
  return [{ text: invite.name, name: true }, { text: " invited you to Radia" }];
}

export function inviteTitle(invite: InvitePreview): string {
  return inviteHeading(invite)
    .map((part) => part.text)
    .join("");
}
