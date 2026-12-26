// The account's answer to the Feed's notifications pill, in its preferences
// (src/features/first-run/preferences.ts): notificationsPill is kept only
// when it's exactly "confirmed", and the pill shows until it is, whatever
// the first-run setup's own answer (notificationsSetup) says.
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  readPreferences,
  shouldShowNotificationsPill,
  type Preferences,
} from "@/features/first-run/preferences";

describe("readPreferences with notificationsPill", () => {
  it("keeps notificationsPill only when it's exactly confirmed", () => {
    expectTypeOf<Preferences["notificationsPill"]>().toEqualTypeOf<"confirmed" | undefined>();
    expect(readPreferences({ notificationsPill: "confirmed" })).toEqual({ notificationsPill: "confirmed" });
    for (const odd of ["Confirmed", "CONFIRMED", " confirmed", "", "done", "declined", "yes", true, 1, null, ["confirmed"], { confirmed: true }]) {
      const result = readPreferences({ notificationsPill: odd });
      expect(result, JSON.stringify(odd)).toEqual({});
      expect(Object.keys(result)).not.toContain("notificationsPill");
    }
  });

  it("drops a bad notificationsPill and keeps every other preference", () => {
    const result = readPreferences({ notificationsPill: "maybe", notificationsSetup: "done", theme: "dark" });
    expect(result).toEqual({ notificationsSetup: "done", theme: "dark" });
    expect(Object.keys(result)).not.toContain("notificationsPill");
  });

  it("keeps a confirmed pill alongside the setup's answer and unknown keys", () => {
    expect(readPreferences({ notificationsPill: "confirmed", notificationsSetup: "declined", theme: "dark" })).toEqual({
      notificationsPill: "confirmed",
      notificationsSetup: "declined",
      theme: "dark",
    });
    // Still drops a bad one, so this test is about the new key.
    expect(readPreferences({ notificationsPill: false, theme: "dark" })).toEqual({ theme: "dark" });
  });
});

describe("shouldShowNotificationsPill", () => {
  it("shows the pill when nothing has been saved", () => {
    expect(shouldShowNotificationsPill({})).toBe(true);
    expect(shouldShowNotificationsPill({ theme: "dark" })).toBe(true);
  });

  it("shows the pill whatever the setup's answer is", () => {
    expect(shouldShowNotificationsPill({ notificationsSetup: "done" })).toBe(true);
    expect(shouldShowNotificationsPill({ notificationsSetup: "declined" })).toBe(true);
  });

  it("hides the pill once the account has confirmed", () => {
    expect(shouldShowNotificationsPill({ notificationsPill: "confirmed" })).toBe(false);
    expect(shouldShowNotificationsPill({ notificationsPill: "confirmed", theme: "dark" })).toBe(false);
  });

  it("hides the pill once confirmed, whatever the setup's answer is", () => {
    expect(shouldShowNotificationsPill({ notificationsPill: "confirmed", notificationsSetup: "done" })).toBe(false);
    expect(shouldShowNotificationsPill({ notificationsPill: "confirmed", notificationsSetup: "declined" })).toBe(false);
  });

  it("shows the pill when the saved value is anything other than confirmed", () => {
    for (const odd of ["Confirmed", "done", "declined", "", null, true, 1, ["confirmed"]]) {
      expect(shouldShowNotificationsPill({ notificationsPill: odd } as unknown as Preferences), JSON.stringify(odd)).toBe(true);
    }
  });

  it("shows the pill when confirmed is only inherited, not the account's own", () => {
    const inherited = Object.create({ notificationsPill: "confirmed" }) as Preferences;
    expect(shouldShowNotificationsPill(inherited)).toBe(true);
  });

  it("shows the pill when the preferences were missing or unreadable", () => {
    expect(shouldShowNotificationsPill(readPreferences(null))).toBe(true);
    expect(shouldShowNotificationsPill(readPreferences(undefined))).toBe(true);
    expect(shouldShowNotificationsPill(readPreferences("garbage"))).toBe(true);
    expect(shouldShowNotificationsPill(readPreferences([{ notificationsPill: "confirmed" }]))).toBe(true);
    expect(shouldShowNotificationsPill(readPreferences({ notificationsPill: "yes" }))).toBe(true);
  });

  it("hides the pill after reading a saved confirmation", () => {
    expect(shouldShowNotificationsPill(readPreferences({ notificationsPill: "confirmed" }))).toBe(false);
    expect(shouldShowNotificationsPill(readPreferences({ notificationsPill: "confirmed", notificationsSetup: "declined" }))).toBe(false);
  });
});
