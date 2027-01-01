"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { isOnboardingProgress, onboardingStep, type OnboardingStep } from "@/features/first-run/onboarding";
import {
  isNotificationsAnswer,
  readPreferences,
  shouldAskForNotifications,
  type Preferences,
} from "@/features/first-run/preferences";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

// The first-run setup's answers and onboarding's progress, kept on the account
// (profiles.preferences). They're all called from the browser, so they accept anything and never throw:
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
  return (await loadPreferencesIfKnown()) ?? {};
}

// The same, but null when they aren't known (logged out, or on any error), for
// what should rather stay away than show twice.
export async function loadPreferencesIfKnown(): Promise<Preferences | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("my_preferences");
    if (error) {
      console.error("Loading preferences failed:", error.code, error.message);
      return null;
    }
    return readPreferences(data);
  } catch (error) {
    console.error("Loading preferences failed:", error);
    return null;
  }
}

// Which part of onboarding to show the signed-in person: the walkthrough, the
// first-song question or nothing ("done", also when logged out or on any
// error, so it never gets in the way). With it, whether they already have a
// pick for the upcoming reveal (null if that wasn't or couldn't be checked)
// and that reveal's time, in the picker's words. `over` says onboarding is
// certainly finished (or was never for this account), so there's no need to
// ask again.
export async function loadOnboarding(): Promise<{
  step: OnboardingStep;
  hasPick: boolean | null;
  revealLabel: string;
  over?: boolean;
}> {
  const nothing = { step: "done", hasPick: null, revealLabel: "" } as const;
  try {
    const user = await getCurrentUser();
    if (!user) return nothing;
    const supabase = await createClient();
    const [profile, saved] = await Promise.all([
      supabase.from("profiles").select("created_at").eq("id", user.id).maybeSingle(),
      supabase.rpc("my_preferences"),
    ]);
    const failure = profile.error ?? saved.error;
    if (failure) {
      console.error("Loading onboarding failed:", failure.code, failure.message);
      return nothing;
    }
    const account = { createdAt: profile.data?.created_at ?? null, preferences: readPreferences(saved.data) };
    // Most accounts have nothing left to see, so their pick isn't looked up.
    if (onboardingStep({ ...account, hasPick: false }) === "done") {
      return { ...nothing, over: account.createdAt !== null };
    }

    const { next } = await getRevealTimes();
    const { data: pick, error } = await supabase
      .from("picks")
      .select("id")
      .eq("user_id", user.id)
      .eq("reveal_at", new Date(next).toISOString())
      .maybeSingle();
    if (error) console.error("Checking for a first pick failed:", error.code, error.message);
    const hasPick = error ? null : Boolean(pick);
    return { step: onboardingStep({ ...account, hasPick }), hasPick, revealLabel: describeRevealTime(next) };
  } catch (error) {
    console.error("Loading onboarding failed:", error);
    return nothing;
  }
}

// Saves how far through onboarding the account is: "first-song" once the
// walkthrough is over, "done" once the question is answered. It never goes
// backwards: "first-song" is saved only when it's certain that "done" isn't.
export async function saveOnboarding(progress: unknown): Promise<{ saved: boolean }> {
  if (!isOnboardingProgress(progress)) return { saved: false };
  try {
    const user = await getCurrentUser();
    if (!user) return { saved: false };
    const supabase = await createClient();
    if (progress === "first-song") {
      const { data, error } = await supabase.rpc("my_preferences");
      if (error) {
        console.error("Checking onboarding's progress failed:", error.code, error.message);
        return { saved: false };
      }
      if (readPreferences(data).onboarding === "done") return { saved: false };
    }
    const { error } = await supabase.rpc("set_my_preference", { key: "onboarding", value: progress });
    if (error) {
      console.error("Saving onboarding's progress failed:", error.code, error.message);
      return { saved: false };
    }
    return { saved: true };
  } catch (error) {
    console.error("Saving onboarding's progress failed:", error);
    return { saved: false };
  }
}
