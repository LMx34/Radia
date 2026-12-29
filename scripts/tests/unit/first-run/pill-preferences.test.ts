// Whether the Feed's notifications pill shows (shouldShowNotificationsPill in
// src/features/first-run/preferences.ts): only where this device's
// notifications are off or blocked, or it's an iPhone browser that needs the
// Home Screen app first, and never once the account's answer is "declined".
// Answers from before everyone was asked again don't count.
import { describe, expect, it } from "vitest";
import { readPreferences, shouldShowNotificationsPill, type Preferences } from "@/features/first-run/preferences";
import type { DeviceState } from "@/features/notifications/push-device";

const SHOWN: DeviceState[] = ["off", "blocked", "needs-home-screen"];
const HIDDEN: DeviceState[] = ["on", "checking", "unsupported", "needs-update"];

const shownFor = (prefs: Preferences) =>
  [...SHOWN, ...HIDDEN].filter((device) => shouldShowNotificationsPill(prefs, device));

describe("shouldShowNotificationsPill", () => {
  it("shows the pill only on a device that's off, blocked or needs the Home Screen app", () => {
    expect(shownFor({})).toEqual(SHOWN);
    expect(shownFor({ theme: "dark" })).toEqual(SHOWN);
  });

  it("hides the pill for a device state it doesn't know", () => {
    for (const odd of ["", "OFF", "granted", "default"]) expect(shouldShowNotificationsPill({}, odd), odd).toBe(false);
  });

  it("still shows the pill on those devices after on or later", () => {
    expect(shownFor({ notificationsAnswer: "on" })).toEqual(SHOWN);
    expect(shownFor({ notificationsAnswer: "later" })).toEqual(SHOWN);
  });

  it("hides the pill on every device once the answer is declined", () => {
    expect(shownFor({ notificationsAnswer: "declined" })).toEqual([]);
    expect(shownFor(readPreferences({ notificationsAnswer: "declined", theme: "dark" }))).toEqual([]);
  });

  it("ignores every answer from before the reset", () => {
    expect(shownFor({ notificationsPill: "confirmed" })).toEqual(SHOWN);
    expect(shownFor({ notificationsPill: "confirmed", notificationsSetup: "declined" })).toEqual(SHOWN);
    expect(shownFor(readPreferences({ notificationsPill: "confirmed", notificationsSetup: "done" }))).toEqual(SHOWN);
  });

  it("counts a missing, unreadable or unexpected answer as no answer", () => {
    expect(shownFor(readPreferences(null))).toEqual(SHOWN);
    expect(shownFor(readPreferences("garbage"))).toEqual(SHOWN);
    for (const odd of ["Declined", "maybe", "", null, true, ["declined"]]) {
      expect(shownFor(readPreferences({ notificationsAnswer: odd })), JSON.stringify(odd)).toEqual(SHOWN);
    }
  });
});
