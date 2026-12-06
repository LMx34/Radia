// The first-run setup's server actions (src/features/first-run/actions.ts):
// saving the answer to the notifications step on the account, and loading
// the account's preferences. They're called straight from the browser, so
// they must cope with anything being sent, and never get in the way.
import { describe, expect, it, vi } from "vitest";
import { loadPreferences, saveNotificationsSetup } from "@/features/first-run/actions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

describe("saving the notifications choice", () => {
  it("saves done under notificationsSetup", async () => {
    fake().answer("rpc:set_my_preference", { data: { notificationsSetup: "done" } });
    expect(await saveNotificationsSetup("done")).toEqual({ saved: true });
    expect(fake().callsFor("rpc:set_my_preference").filter((call) => call.method === "rpc")).toHaveLength(1);
    expect(fake().argsOf("rpc:set_my_preference", "rpc")).toEqual([{ key: "notificationsSetup", value: "done" }]);
  });

  it("saves declined under notificationsSetup", async () => {
    fake().answer("rpc:set_my_preference", { data: { notificationsSetup: "declined" } });
    expect(await saveNotificationsSetup("declined")).toEqual({ saved: true });
    expect(fake().argsOf("rpc:set_my_preference", "rpc")).toEqual([{ key: "notificationsSetup", value: "declined" }]);
  });

  it("sets only that one key, so the database keeps the others", async () => {
    fake().answer("rpc:set_my_preference", { data: { notificationsSetup: "done", theme: "dark" } });
    expect(await saveNotificationsSetup("done")).toEqual({ saved: true });
    expect(fake().argsOf("rpc:set_my_preference", "rpc")).toEqual([{ key: "notificationsSetup", value: "done" }]);
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("is fine saving the same choice twice, and replaces one choice with the other", async () => {
    expect(await saveNotificationsSetup("done")).toEqual({ saved: true });
    expect(await saveNotificationsSetup("done")).toEqual({ saved: true });
    expect(await saveNotificationsSetup("declined")).toEqual({ saved: true });
    const values = fake()
      .callsFor("rpc:set_my_preference")
      .filter((call) => call.method === "rpc")
      .map((call) => call.args[0]);
    expect(values).toEqual([
      { key: "notificationsSetup", value: "done" },
      { key: "notificationsSetup", value: "done" },
      { key: "notificationsSetup", value: "declined" },
    ]);
  });

  it("refuses anything other than done or declined without asking the database", async () => {
    const odd: unknown[] = ["maybe", "later", "DONE", "Done", " done", "", null, undefined, 1, true, ["done"], { value: "done" }];
    for (const choice of odd) {
      expect(await saveNotificationsSetup(choice)).toEqual({ saved: false });
    }
    expect(fake().wasCalled("rpc:set_my_preference")).toBe(false);
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("saves nothing for a logged-out visitor, without sending them anywhere", async () => {
    signOut();
    expect(await saveNotificationsSetup("done")).toEqual({ saved: false });
    expect(await saveNotificationsSetup("declined")).toEqual({ saved: false });
    expect(fake().wasCalled("rpc:set_my_preference")).toBe(false);
  });

  it("says it wasn't saved when the database refuses, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:set_my_preference", { error: { code: "22023", message: "too big" } });
    expect(await saveNotificationsSetup("declined")).toEqual({ saved: false });
  });

  it("says it wasn't saved when the request itself fails, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(fake().client, "rpc").mockImplementation(() => {
      throw new Error("network down");
    });
    expect(await saveNotificationsSetup("done")).toEqual({ saved: false });
  });
});

describe("loading preferences", () => {
  it("gives back the signed-in person's preferences from my_preferences", async () => {
    fake().answer("rpc:my_preferences", { data: { notificationsSetup: "declined", theme: "dark" } });
    expect(await loadPreferences()).toEqual({ notificationsSetup: "declined", theme: "dark" });
    expect(fake().wasCalled("rpc:my_preferences")).toBe(true);
  });

  it("gives empty preferences for an account with none", async () => {
    fake().answer("rpc:my_preferences", { data: {} });
    expect(await loadPreferences()).toEqual({});
  });

  it("tidies what the database gave back", async () => {
    fake().answer("rpc:my_preferences", { data: { notificationsSetup: "maybe", theme: "dark" } });
    const result = await loadPreferences();
    expect(result).toEqual({ theme: "dark" });
    expect(Object.keys(result)).not.toContain("notificationsSetup");
  });

  it("gives empty preferences when the database returns something that isn't an object", async () => {
    fake().answer("rpc:my_preferences", { data: null }, { data: "done" }, { data: [{ notificationsSetup: "done" }] });
    expect(await loadPreferences()).toEqual({});
    expect(await loadPreferences()).toEqual({});
    expect(await loadPreferences()).toEqual({});
  });

  it("gives empty preferences on a database error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_preferences", { data: { notificationsSetup: "done" }, error: { message: "unavailable" } });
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
