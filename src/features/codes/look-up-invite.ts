import "server-only";
import { cache } from "react";
import { cleanCode, isCode } from "@/features/codes/codes";
import type { InvitePreview } from "@/features/codes/invite-preview";
import { createAdminClient } from "@/lib/supabase/admin";

// Whose code this is, for an invite link's preview card: just the name and
// whether it's a person or a group (null if no code matches). Sign-up shows
// logged-out visitors the same name, the same way. Asked once per request.
export const lookUpInvite = cache(async (typed: string): Promise<InvitePreview> => {
  const code = cleanCode(typed);
  if (!isCode(code)) return null;
  const { data, error } = await createAdminClient().rpc("check_code", { p_code: code });
  if (error) {
    console.error("Checking an invite code for its preview failed:", error.code, error.message);
    return null;
  }
  const match = data?.[0];
  return match ? { kind: match.kind === "group" ? "group" : "person", name: match.target_name } : null;
});
