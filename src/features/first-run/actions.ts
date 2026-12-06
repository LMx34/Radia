"use server";

import type { Preferences } from "@/features/first-run/preferences";

// Stub for /feature notification-preferences: replaced by the implementation.
export async function saveNotificationsSetup(choice: unknown): Promise<{ saved: boolean }> {
  void choice;
  return undefined as unknown as { saved: boolean };
}

// Stub for /feature notification-preferences: replaced by the implementation.
export async function loadPreferences(): Promise<Preferences> {
  return undefined as unknown as Preferences;
}
