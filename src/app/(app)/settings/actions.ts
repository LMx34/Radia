"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { MAX_DISPLAY_NAME_LENGTH } from "@/lib/auth-rules";
import { createClient } from "@/lib/supabase/server";

export type NameFormState = {
  error?: string;
  saved?: boolean;
  values?: { displayName: string };
};

// Changes your display name. The database only lets people change their own.
export async function updateDisplayName(
  _previous: NameFormState,
  formData: FormData,
): Promise<NameFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const displayName = String(formData.get("displayName") ?? "").replace(/\s+/g, " ").trim();
  const values = { displayName };
  if (!displayName) {
    return { error: "Please enter your name.", values };
  }
  if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      error: `Please keep your name to ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
      values,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: displayName })
    .eq("id", user.id);
  if (error) {
    console.error("Changing a name failed:", error.code, error.message);
    return { error: "We couldn’t save your name. Please try again.", values };
  }

  refresh(); // so the new name (and initial) shows everywhere straight away
  return { saved: true, values };
}
