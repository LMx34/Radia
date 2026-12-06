// Stub for /feature notification-preferences: replaced by the implementation.

export type NotificationsSetupChoice = "done" | "declined";

export type Preferences = { notificationsSetup?: NotificationsSetupChoice; [key: string]: unknown };

// Stub for /feature notification-preferences: replaced by the implementation.
export function readPreferences(raw: unknown): Preferences {
  void raw;
  return undefined as unknown as Preferences;
}

// Stub for /feature notification-preferences: replaced by the implementation.
export function shouldAskForNotifications(prefs: Preferences): boolean {
  void prefs;
  return undefined as unknown as boolean;
}
