"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { isNotificationsSetupChoice, readPreferences, type Preferences } from "@/features/first-run/preferences";
import { createClient } from "@/lib/supabase/server";

// The first-run setup's answers, kept on the account (profiles.preferences).
// Both are called from the browser, so they accept anything and never throw:
// at worst the setup asks again next time.

// Saves the notifications step's answer: "done" or "declined". Any other
// preferences already saved are kept (set_my_preference changes one key).
export async function saveNotificationsSetup(choice: unknown): Promise<{ saved: boolean }> {
  if (!isNotificationsSetupChoice(choice)) return { saved: false };
  try {
    const user = await getCurrentUser();
    if (!user) return { saved: false };
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_my_preference", { key: "notificationsSetup", value: choice });
    if (error) {
      console.error("Saving the notifications setup choice failed:", error.code, error.message);
      return { saved: false };
    }
    return { saved: true };
  } catch (error) {
    console.error("Saving the notifications setup choice failed:", error);
    return { saved: false };
  }
}

// The signed-in person's preferences, or {} (logged out, or on any error),
// which means the setup asks as usual.
export async function loadPreferences(): Promise<Preferences> {
  try {
    const user = await getCurrentUser();
    if (!user) return {};
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("my_preferences");
    if (error) {
      console.error("Loading preferences failed:", error.code, error.message);
      return {};
    }
    return readPreferences(data);
  } catch (error) {
    console.error("Loading preferences failed:", error);
    return {};
  }
}

// Stub for /feature feed-notifications-pill: replaced by the implementation.
export async function confirmNotificationsPill(): Promise<{ saved: boolean }> {
  return undefined as unknown as { saved: boolean };
}
