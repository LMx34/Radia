// The first-run setup's server actions (src/features/first-run/actions.ts):
// saving the account's answer about notifications (notificationsAnswer: "on",
// "later" or "declined"), and loading the account's preferences. They're
// called straight from the browser, so they must cope with anything being
// sent, and never get in the way.
import { describe, expect, it, vi } from "vitest";
import * as actions from "@/features/first-run/actions";
import { loadPreferences, saveNotificationsAnswer } from "@/features/first-run/actions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

// What was sent to set_my_preference, in order.
const saves = () =>
  fake()
    .callsFor("rpc:set_my_preference")
    .filter((call) => call.method === "rpc")
    .map((call) => call.args[0]);
const saved = (value: string) => ({ key: "notificationsAnswer", value });

describe("saving the notifications answer", () => {
  it("saves on, later and declined under notificationsAnswer, with one call each", async () => {
    fake().answer("rpc:my_preferences", { data: {} });
    for (const answer of ["on", "later", "declined"]) {
      const before = saves().length;
      expect(await saveNotificationsAnswer(answer), answer).toEqual({ saved: true });
      expect(saves().slice(before)).toEqual([saved(answer)]);
    }
    // Only through set_my_preference, which keeps every other preference.
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("replaces the two old actions", () => {
    expect(Object.keys(actions)).toContain("saveNotificationsAnswer");
    expect(Object.keys(actions)).not.toContain("saveNotificationsSetup");
    expect(Object.keys(actions)).not.toContain("confirmNotificationsPill");
  });

  it("refuses anything else without changing anything", async () => {
    fake().answer("rpc:my_preferences", { data: {} });
    const odd: unknown[] = ["done", "confirmed", "maybe", "ON", " later", "", null, undefined, 1, true, ["on"], { value: "on" }];
    for (const answer of odd) {
      expect(await saveNotificationsAnswer(answer), JSON.stringify(answer)).toEqual({ saved: false });
    }
    expect(saves()).toEqual([]);
    expect(await saveNotificationsAnswer("on")).toEqual({ saved: true });
  });

  it("saves nothing for a logged-out visitor, without sending them anywhere", async () => {
    fake().answer("rpc:my_preferences", { data: {} });
    expect(await saveNotificationsAnswer("on")).toEqual({ saved: true });
    signOut();
    for (const answer of ["on", "later", "declined"]) {
      expect(await saveNotificationsAnswer(answer), answer).toEqual({ saved: false });
    }
    expect(saves()).toEqual([saved("on")]);
  });

  it("says it wasn't saved when the database refuses, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_preferences", { data: {} });
    fake().answer("rpc:set_my_preference", { error: { code: "22023", message: "too big" } });
    for (const answer of ["on", "later", "declined"]) {
      expect(await saveNotificationsAnswer(answer), answer).toEqual({ saved: false });
    }
    expect(saves()).toEqual([saved("on"), saved("later"), saved("declined")]);
  });

  it("says it wasn't saved when the request itself fails, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.spyOn(fake().client, "rpc").mockImplementation(() => {
      throw new Error("network down");
    });
    for (const answer of ["on", "later", "declined"]) {
      expect(await saveNotificationsAnswer(answer), answer).toEqual({ saved: false });
    }
    expect(rpc).toHaveBeenCalled();
  });
});

describe("saving later", () => {
  it("looks at the saved answer first, then saves over on, later or nothing", async () => {
    for (const before of [{}, { notificationsAnswer: "on" }, { notificationsAnswer: "later" }, { theme: "dark" }]) {
      fake().answer("rpc:my_preferences", { data: before });
      fake().calls.length = 0;
      expect(await saveNotificationsAnswer("later"), JSON.stringify(before)).toEqual({ saved: true });
      const order = fake().calls.filter((call) => call.method === "rpc").map((call) => call.key);
      expect(order).toEqual(["rpc:my_preferences", "rpc:set_my_preference"]);
      expect(saves()).toEqual([saved("later")]);
    }
  });

  it("never replaces a saved declined", async () => {
    fake().answer("rpc:my_preferences", { data: { notificationsAnswer: "declined", theme: "dark" } });
    expect(await saveNotificationsAnswer("later")).toEqual({ saved: false });
    expect(fake().wasCalled("rpc:my_preferences")).toBe(true);
    expect(saves()).toEqual([]);
  });

  it("saves nothing when the saved answer can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_preferences", { error: { code: "XX000", message: "unavailable" } });
    expect(await saveNotificationsAnswer("later")).toEqual({ saved: false });
    expect(fake().wasCalled("rpc:my_preferences")).toBe(true);
    expect(saves()).toEqual([]);
  });

  it("counts an old or unexpected answer as no answer, and saves", async () => {
    for (const before of [
      { notificationsSetup: "declined", notificationsPill: "confirmed" },
      { notificationsAnswer: "Declined" },
      { notificationsAnswer: ["declined"] },
    ]) {
      fake().answer("rpc:my_preferences", { data: before });
      expect(await saveNotificationsAnswer("later"), JSON.stringify(before)).toEqual({ saved: true });
    }
    expect(saves()).toEqual([saved("later"), saved("later"), saved("later")]);
  });

  it("is the only answer that depends on the saved one: on and declined always save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_preferences", { data: { notificationsAnswer: "declined" } });
    expect(await saveNotificationsAnswer("on")).toEqual({ saved: true });
    fake().answer("rpc:my_preferences", { error: { message: "unavailable" } });
    expect(await saveNotificationsAnswer("on")).toEqual({ saved: true });
    expect(await saveNotificationsAnswer("declined")).toEqual({ saved: true });
    expect(saves()).toEqual([saved("on"), saved("on"), saved("declined")]);
  });
});

describe("loading preferences", () => {
  it("gives back the signed-in person's preferences from my_preferences", async () => {
    fake().answer("rpc:my_preferences", { data: { notificationsAnswer: "declined", theme: "dark" } });
    expect(await loadPreferences()).toEqual({ notificationsAnswer: "declined", theme: "dark" });
    expect(fake().wasCalled("rpc:my_preferences")).toBe(true);
  });

  it("gives empty preferences for an account with none", async () => {
    fake().answer("rpc:my_preferences", { data: {} });
    expect(await loadPreferences()).toEqual({});
  });

  it("tidies what the database gave back", async () => {
    fake().answer("rpc:my_preferences", { data: { notificationsAnswer: "maybe", theme: "dark" } });
    const result = await loadPreferences();
    expect(result).toEqual({ theme: "dark" });
    expect(Object.keys(result)).not.toContain("notificationsAnswer");
  });

  it("gives empty preferences when the database returns something that isn't an object", async () => {
    fake().answer("rpc:my_preferences", { data: null }, { data: "on" }, { data: [{ notificationsAnswer: "on" }] });
    expect(await loadPreferences()).toEqual({});
    expect(await loadPreferences()).toEqual({});
    expect(await loadPreferences()).toEqual({});
  });

  it("gives empty preferences on a database error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_preferences", { data: { notificationsAnswer: "on" }, error: { message: "unavailable" } });
    expect(await loadPreferences()).toEqual({});
  });

  it("gives empty preferences when the request itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(fake().client, "rpc").mockImplementation(() => {
      throw new Error("network down");
    });
    expect(await loadPreferences()).toEqual({});
  });

  it("gives empty preferences to a logged-out visitor, without asking the database", async () => {
    signOut();
    expect(await loadPreferences()).toEqual({});
    expect(fake().wasCalled("rpc:my_preferences")).toBe(false);
  });
});
