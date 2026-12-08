// What a Radia link's preview card says in iMessage, WhatsApp and the like.
// An invite link's card names only the person or group the code belongs to,
// as sign-up does: never photos, member counts or songs. A code that's been
// replaced, or was never right, gets a general invitation instead.
import { REVEAL_SCHEDULE } from "@/config";
import { cleanCode, codePath } from "@/features/codes/codes";

// "Sunday at 1pm", from the reveal's one setting.
const [hour, minute] = REVEAL_SCHEDULE.time.split(":").map(Number);
const REVEAL_CLOCK = `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`;

export const SHARE_DESCRIPTION = `Pick a song every week. See your friends’ picks on ${REVEAL_SCHEDULE.day} at ${REVEAL_CLOCK}.`;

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

// The general invitation picture, shared by every code that doesn't match
// anyone, so a made-up code never has a picture of its own drawn.
export const GENERAL_CARD = "/invite-preview/card";

// A short fingerprint of the name a card shows (FNV-1a, in base 36). It ends
// the picture's address, so a changed name, or a replaced code, always gets a
// new address and no chat app or Vercel server can show a picture kept from
// before. Not a secret: the picture checks it against the code.
export function cardVersion(invite: NonNullable<InvitePreview>): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(`${invite.kind}:${invite.name}`)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

// Where an invite link's preview card gets its picture: one address per code,
// however the code was typed (capitals, no dash) and whichever link it came
// from (/add for a person's code, /join for a group's). Vercel keeps each
// address separately, so the picture is drawn only here.
export function inviteCardPath(code: string, invite: InvitePreview): string {
  if (!invite) return GENERAL_CARD;
  return `/invite-preview${codePath(invite.kind, cleanCode(code))}/card/${cardVersion(invite)}`;
}
