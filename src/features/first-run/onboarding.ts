import { ONBOARDING_FROM } from "@/config";
import type { Preferences } from "@/features/first-run/preferences";

// Onboarding, after the setup's own steps: a new account sees the walkthrough
// once, then is asked for its first song once. Progress is kept on the
// account, as `onboarding` in its preferences:
//   first-song  the walkthrough is over (finished or skipped);
//   done        the question has been answered (a pick, or "Not now").
// Anything else counts as not started.
export type OnboardingStep = "walkthrough" | "first-song" | "done";
export type OnboardingProgress = Exclude<OnboardingStep, "walkthrough">;

export function isOnboardingProgress(value: unknown): value is OnboardingProgress {
  return value === "first-song" || value === "done";
}

// What to show the account now ("done" is nothing). `hasPick` is whether it
// has a pick for the upcoming reveal, or null if that couldn't be checked:
// the question is only asked when it's certain there isn't one, so a pick is
// never replaced by accident.
export function onboardingStep({
  createdAt,
  preferences,
  hasPick,
}: {
  createdAt: string | null;
  preferences: Preferences;
  hasPick: boolean | null;
}): OnboardingStep {
  const isNew = createdAt !== null && Date.parse(createdAt) >= Date.parse(ONBOARDING_FROM);
  if (!isNew || preferences.onboarding === "done") return "done";
  if (preferences.onboarding !== "first-song") return "walkthrough";
  return hasPick === false ? "first-song" : "done";
}
