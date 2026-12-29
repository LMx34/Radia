// The account's preferences (profiles.preferences), as the app reads them.
// The database holds a JSON object that only its owner can read or change.
// It's read defensively: anything missing, unexpected or unreadable counts as
// "not decided", so the first-run setup falls back to asking. New keys can be
// added without a migration, and keys this version doesn't know are kept.
// No imports: test scripts load this file directly.

// The account's latest answer about notifications. Everyone was asked again
// in December 2026, so answers from before then, under two older keys
// (notificationsSetup and notificationsPill), stay in the database but don't
// count.
//   on        turned on, or confirmed on a device that has them;
//   later     "Maybe later";
//   declined  "Don’t ask me again", or turned off in Settings.
export type NotificationsAnswer = "on" | "later" | "declined";

export type Preferences = {
  notificationsAnswer?: NotificationsAnswer;
  [key: string]: unknown;
};

export function isNotificationsAnswer(value: unknown): value is NotificationsAnswer {
  return value === "on" || value === "later" || value === "declined";
}

// Whatever the database gave back, as Preferences. Never throws.
export function readPreferences(raw: unknown): Preferences {
  try {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    const preferences: Preferences = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key === "notificationsAnswer" && !isNotificationsAnswer(value)) continue;
      // defineProperty, so a "__proto__" key is kept as a key, never as the prototype.
      Object.defineProperty(preferences, key, { value, enumerable: true, writable: true, configurable: true });
    }
    return preferences;
  } catch {
    return {};
  }
}

// The notifications step asks, wherever a device's notifications are off,
// until the account has said "declined". "on" doesn't stop it: having them
// on a computer doesn't mean the phone has them.
export function shouldAskForNotifications(prefs: Preferences): boolean {
  return !(prefs != null && Object.hasOwn(prefs, "notificationsAnswer") && prefs.notificationsAnswer === "declined");
}

// The Feed's notifications pill shows on a device that could have
// notifications but doesn't, on the same terms. `device` is a DeviceState
// (src/features/notifications/push-device.ts).
export function shouldShowNotificationsPill(prefs: Preferences, device: string): boolean {
  return ["off", "blocked", "needs-home-screen"].includes(device) && shouldAskForNotifications(prefs);
}
