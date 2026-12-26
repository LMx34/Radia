// The account's preferences (profiles.preferences), as the app reads them.
// The database holds a JSON object that only its owner can read or change.
// It's read defensively: anything missing, unexpected or unreadable counts as
// "not decided", so the first-run setup falls back to asking. New keys can be
// added without a migration, and keys this version doesn't know are kept.
// No imports: test scripts load this file directly.

export type NotificationsSetupChoice = "done" | "declined";

export type Preferences = {
  notificationsSetup?: NotificationsSetupChoice;
  notificationsPill?: "confirmed";
  [key: string]: unknown;
};

export function isNotificationsSetupChoice(value: unknown): value is NotificationsSetupChoice {
  return value === "done" || value === "declined";
}

// Whatever the database gave back, as Preferences. Never throws.
export function readPreferences(raw: unknown): Preferences {
  try {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    const preferences: Preferences = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key === "notificationsSetup" && !isNotificationsSetupChoice(value)) continue;
      // defineProperty, so a "__proto__" key is kept as a key, never as the prototype.
      Object.defineProperty(preferences, key, { value, enumerable: true, writable: true, configurable: true });
    }
    return preferences;
  } catch {
    return {};
  }
}

// The notifications step asks until the account has said "done" or "declined".
export function shouldAskForNotifications(prefs: Preferences): boolean {
  return !(prefs != null && Object.hasOwn(prefs, "notificationsSetup") && isNotificationsSetupChoice(prefs.notificationsSetup));
}

// Stub for /feature feed-notifications-pill: replaced by the implementation.
export function shouldShowNotificationsPill(prefs: Preferences): boolean {
  void prefs;
  return undefined as unknown as boolean;
}
