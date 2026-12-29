// Account preferences (src/features/first-run/preferences.ts): reading
// whatever the database gave back, and whether to offer the notifications
// step of the first-run setup. Only an own notificationsAnswer of "declined"
// stops it: a missing or unreadable answer, and any answer from before
// everyone was asked again (notificationsSetup, notificationsPill), means
// "ask". The old values are kept as unknown keys and ignored.
import { describe, expect, expectTypeOf, it } from "vitest";
import * as preferences from "@/features/first-run/preferences";
import {
  isNotificationsAnswer,
  readPreferences,
  shouldAskForNotifications,
  type NotificationsAnswer,
  type Preferences,
} from "@/features/first-run/preferences";

const BAD_ANSWERS = ["maybe", "ON", "Later", " declined", "", "done", "confirmed", true, 1, null, ["on"], { on: true }];

describe("isNotificationsAnswer", () => {
  it("is true only for exactly on, later and declined", () => {
    expectTypeOf<NotificationsAnswer>().toEqualTypeOf<"on" | "later" | "declined">();
    expect(["on", "later", "declined"].map(isNotificationsAnswer)).toEqual([true, true, true]);
    for (const odd of [...BAD_ANSWERS, undefined]) expect(isNotificationsAnswer(odd), JSON.stringify(odd)).toBe(false);
  });

  it("replaces the check for the old answers", () => {
    expect(Object.keys(preferences)).toContain("isNotificationsAnswer");
    expect(Object.keys(preferences)).not.toContain("isNotificationsSetupChoice");
  });
});

describe("readPreferences", () => {
  it("turns anything that isn't a plain JSON object into empty preferences", () => {
    expect(readPreferences(null)).toEqual({});
    expect(readPreferences(undefined)).toEqual({});
    expect(readPreferences("on")).toEqual({});
    expect(readPreferences('{"notificationsAnswer":"on"}')).toEqual({});
    expect(readPreferences(42)).toEqual({});
    expect(readPreferences(0)).toEqual({});
    expect(readPreferences(true)).toEqual({});
    expect(readPreferences([])).toEqual({});
    expect(readPreferences(["on"])).toEqual({});
    expect(readPreferences([{ notificationsAnswer: "on" }])).toEqual({});
  });

  it("keeps an empty object empty", () => {
    expect(readPreferences({})).toEqual({});
  });

  it("keeps an answer of on, later or declined, and drops any other while keeping the rest", () => {
    expectTypeOf<Preferences["notificationsAnswer"]>().toEqualTypeOf<NotificationsAnswer | undefined>();
    for (const answer of ["on", "later", "declined"]) {
      expect(readPreferences({ notificationsAnswer: answer, theme: "dark" })).toEqual({ notificationsAnswer: answer, theme: "dark" });
    }
    for (const odd of BAD_ANSWERS) {
      const result = readPreferences({ notificationsAnswer: odd, theme: "dark" });
      expect(result, JSON.stringify(odd)).toEqual({ theme: "dark" });
      expect(Object.keys(result)).not.toContain("notificationsAnswer");
    }
  });

  it("keeps unknown keys as they are", () => {
    const raw = { theme: "dark", count: 3, nested: { a: [1, 2] }, empty: null };
    expect(readPreferences(raw)).toEqual({ theme: "dark", count: 3, nested: { a: [1, 2] }, empty: null });
  });

  it("keeps the two old answers as unknown keys, whatever they hold", () => {
    expect(readPreferences({ notificationsSetup: "done", notificationsPill: "confirmed" })).toEqual({
      notificationsSetup: "done",
      notificationsPill: "confirmed",
    });
    expect(readPreferences({ notificationsSetup: "maybe", notificationsPill: false, notificationsAnswer: "later" })).toEqual({
      notificationsSetup: "maybe",
      notificationsPill: false,
      notificationsAnswer: "later",
    });
  });

  it("never throws, whatever it's given", () => {
    const odd: unknown[] = [null, undefined, "", "x", NaN, -1, false, [], [null], () => {}, Symbol("x"), BigInt(10)];
    for (const raw of odd) {
      let result: unknown = "threw";
      try {
        result = readPreferences(raw);
      } catch {
        result = "threw";
      }
      expect(result).toEqual({});
    }
  });
});

describe("shouldAskForNotifications", () => {
  it("asks when nothing has been decided", () => {
    expect(shouldAskForNotifications({})).toBe(true);
  });

  it("asks an account with only unrelated keys", () => {
    expect(shouldAskForNotifications({ theme: "dark", count: 3 })).toBe(true);
  });

  it("asks again after on or later, but not after declined", () => {
    expect(shouldAskForNotifications({ notificationsAnswer: "on" })).toBe(true);
    expect(shouldAskForNotifications({ notificationsAnswer: "later" })).toBe(true);
    expect(shouldAskForNotifications({ notificationsAnswer: "declined" })).toBe(false);
    expect(shouldAskForNotifications({ notificationsAnswer: "declined", theme: "dark" })).toBe(false);
  });

  it("ignores every answer from before the reset", () => {
    expect(shouldAskForNotifications({ notificationsSetup: "done" })).toBe(true);
    expect(shouldAskForNotifications({ notificationsSetup: "declined" })).toBe(true);
    expect(shouldAskForNotifications({ notificationsSetup: "declined", notificationsPill: "confirmed" })).toBe(true);
    expect(shouldAskForNotifications(readPreferences({ notificationsSetup: "declined", notificationsPill: "confirmed" }))).toBe(true);
  });

  it("doesn't ask after a new declined, whatever the old answers say", () => {
    expect(shouldAskForNotifications({ notificationsAnswer: "declined", notificationsSetup: "done" })).toBe(false);
    expect(shouldAskForNotifications(readPreferences({ notificationsAnswer: "declined", notificationsPill: "confirmed" }))).toBe(false);
  });

  it("asks when declined is only inherited, not the account's own", () => {
    const inherited = Object.create({ notificationsAnswer: "declined" }) as Preferences;
    expect(shouldAskForNotifications(inherited)).toBe(true);
    expect(shouldAskForNotifications({ notificationsAnswer: "declined" })).toBe(false);
  });

  it("asks when the saved value is anything else", () => {
    for (const odd of BAD_ANSWERS) {
      expect(shouldAskForNotifications({ notificationsAnswer: odd } as unknown as Preferences), JSON.stringify(odd)).toBe(true);
    }
  });

  it("asks when the preferences couldn't be read", () => {
    expect(shouldAskForNotifications(readPreferences(null))).toBe(true);
    expect(shouldAskForNotifications(readPreferences("garbage"))).toBe(true);
    expect(shouldAskForNotifications(readPreferences({ notificationsAnswer: "Declined" }))).toBe(true);
  });
});
