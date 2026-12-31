"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import type { OnboardingStep } from "@/features/first-run/onboarding";
import {
  isNotificationsAnswer,
  readPreferences,
  shouldAskForNotifications,
  type Preferences,
} from "@/features/first-run/preferences";
import { createClient } from "@/lib/supabase/server";

// The first-run setup's answers, kept on the account (profiles.preferences).
// Both are called from the browser, so they accept anything and never throw:
// at worst the setup asks again next time.

// Saves the account's answer about notifications: "on", "later" or
// "declined". Any other preferences are kept (set_my_preference changes one
// key). "later" never replaces "declined", so putting the setup off after
// "Show the setup again" doesn't start it asking again.
export async function saveNotificationsAnswer(answer: unknown): Promise<{ saved: boolean }> {
  if (!isNotificationsAnswer(answer)) return { saved: false };
  try {
    const user = await getCurrentUser();
    if (!user) return { saved: false };
    const supabase = await createClient();
    if (answer === "later") {
      const { data, error } = await supabase.rpc("my_preferences");
      if (error) {
        console.error("Checking the notifications answer failed:", error.code, error.message);
        return { saved: false };
      }
      if (!shouldAskForNotifications(readPreferences(data))) return { saved: false };
    }
    const { error } = await supabase.rpc("set_my_preference", { key: "notificationsAnswer", value: answer });
    if (error) {
      console.error("Saving the notifications answer failed:", error.code, error.message);
      return { saved: false };
    }
    return { saved: true };
  } catch (error) {
    console.error("Saving the notifications answer failed:", error);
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

// Stub for /feature onboarding-walkthrough: replaced by the implementation.
export async function loadOnboarding(): Promise<{ step: OnboardingStep; hasPick: boolean | null; revealLabel: string }> {
  return undefined as unknown as { step: OnboardingStep; hasPick: boolean | null; revealLabel: string };
}

// Stub for /feature onboarding-walkthrough: replaced by the implementation.
export async function saveOnboarding(progress: unknown): Promise<{ saved: boolean }> {
  void progress;
  return undefined as unknown as { saved: boolean };
}
