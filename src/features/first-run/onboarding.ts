import type { Preferences } from "@/features/first-run/preferences";

// Stub for /feature onboarding-walkthrough: replaced by the implementation.
export type OnboardingStep = "walkthrough" | "first-song" | "done";

// Stub for /feature onboarding-walkthrough: replaced by the implementation.
export function onboardingStep(account: {
  createdAt: string | null;
  preferences: Preferences;
  hasPick: boolean | null;
}): OnboardingStep {
  void account;
  return undefined as unknown as OnboardingStep;
}
