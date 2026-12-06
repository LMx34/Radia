// Account preferences (src/features/first-run/preferences.ts): reading
// whatever the database gave back, and whether to offer the notifications
// step of the first-run setup. A missing or unreadable field always means
// "ask".
import { describe, expect, it } from "vitest";
import {
  readPreferences,
  shouldAskForNotifications,
  type Preferences,
} from "@/features/first-run/preferences";

describe("readPreferences", () => {
  it("turns anything that isn't a plain JSON object into empty preferences", () => {
    expect(readPreferences(null)).toEqual({});
    expect(readPreferences(undefined)).toEqual({});
    expect(readPreferences("done")).toEqual({});
    expect(readPreferences('{"notificationsSetup":"done"}')).toEqual({});
    expect(readPreferences(42)).toEqual({});
    expect(readPreferences(0)).toEqual({});
    expect(readPreferences(true)).toEqual({});
    expect(readPreferences([])).toEqual({});
    expect(readPreferences(["done"])).toEqual({});
    expect(readPreferences([{ notificationsSetup: "done" }])).toEqual({});
  });

  it("keeps an empty object empty", () => {
    expect(readPreferences({})).toEqual({});
  });

  it("keeps a notifications choice of done or declined", () => {
    expect(readPreferences({ notificationsSetup: "done" })).toEqual({ notificationsSetup: "done" });
    expect(readPreferences({ notificationsSetup: "declined" })).toEqual({ notificationsSetup: "declined" });
  });

  it("keeps unknown keys as they are", () => {
    const raw = { theme: "dark", count: 3, nested: { a: [1, 2] }, empty: null };
    expect(readPreferences(raw)).toEqual({ theme: "dark", count: 3, nested: { a: [1, 2] }, empty: null });
    expect(readPreferences({ notificationsSetup: "declined", theme: "dark" })).toEqual({
      notificationsSetup: "declined",
      theme: "dark",
    });
  });

  it("drops a notifications choice that isn't done or declined, and keeps the rest", () => {
    for (const odd of ["maybe", "DONE", "Done", " done", "", "later", true, 1, null, ["done"], { done: true }]) {
      const result = readPreferences({ notificationsSetup: odd, theme: "dark" });
      expect(result).toEqual({ theme: "dark" });
      expect(Object.keys(result)).not.toContain("notificationsSetup");
    }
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

  it("doesn't ask once it's been done", () => {
    expect(shouldAskForNotifications({ notificationsSetup: "done" })).toBe(false);
    expect(shouldAskForNotifications({ notificationsSetup: "done", theme: "dark" })).toBe(false);
  });

  it("doesn't ask once it's been declined", () => {
    expect(shouldAskForNotifications({ notificationsSetup: "declined" })).toBe(false);
  });

  it("asks when the saved value is anything else", () => {
    for (const odd of ["maybe", "DONE", "", null, true, 1]) {
      expect(shouldAskForNotifications({ notificationsSetup: odd } as unknown as Preferences)).toBe(true);
    }
  });

  it("asks when the preferences couldn't be read", () => {
    expect(shouldAskForNotifications(readPreferences(null))).toBe(true);
    expect(shouldAskForNotifications(readPreferences("garbage"))).toBe(true);
    expect(shouldAskForNotifications(readPreferences({ notificationsSetup: "later" }))).toBe(true);
  });

  it("doesn't ask after reading a saved done or declined", () => {
    expect(shouldAskForNotifications(readPreferences({ notificationsSetup: "done" }))).toBe(false);
    expect(shouldAskForNotifications(readPreferences({ notificationsSetup: "declined", theme: "x" }))).toBe(false);
  });
});
