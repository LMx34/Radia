// Confirming the Feed's notifications pill (confirmNotificationsPill in
// src/features/first-run/actions.ts): saves notificationsPill: "confirmed"
// through set_my_preference, keeping every other preference, and never
// throws, as it's called straight from the browser.
import { describe, expect, it, vi } from "vitest";
import { confirmNotificationsPill } from "@/features/first-run/actions";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const preferenceCalls = () =>
  fake()
    .callsFor("rpc:set_my_preference")
    .filter((call) => call.method === "rpc")
    .map((call) => call.args[0]);

describe("confirming the notifications pill", () => {
  it("saves notificationsPill as confirmed with one call to set_my_preference", async () => {
    fake().answer("rpc:set_my_preference", { data: { notificationsPill: "confirmed" } });
    expect(await confirmNotificationsPill()).toEqual({ saved: true });
    expect(preferenceCalls()).toEqual([{ key: "notificationsPill", value: "confirmed" }]);
  });

  it("sets only that one key and never touches the profiles table", async () => {
    fake().answer("rpc:set_my_preference", { data: { notificationsPill: "confirmed", notificationsSetup: "declined", theme: "dark" } });
    expect(await confirmNotificationsPill()).toEqual({ saved: true });
    expect(preferenceCalls()).toEqual([{ key: "notificationsPill", value: "confirmed" }]);
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("is fine confirming twice", async () => {
    expect(await confirmNotificationsPill()).toEqual({ saved: true });
    expect(await confirmNotificationsPill()).toEqual({ saved: true });
    expect(preferenceCalls()).toEqual([
      { key: "notificationsPill", value: "confirmed" },
      { key: "notificationsPill", value: "confirmed" },
    ]);
  });

  it("saves nothing for a logged-out visitor, without sending them anywhere", async () => {
    signOut();
    expect(await confirmNotificationsPill()).toEqual({ saved: false });
    expect(fake().wasCalled("rpc:set_my_preference")).toBe(false);
    expect(fake().wasCalled("table:profiles")).toBe(false);
  });

  it("says it wasn't saved when the database refuses, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:set_my_preference", { error: { code: "42501", message: "not allowed" } });
    expect(await confirmNotificationsPill()).toEqual({ saved: false });
  });

  it("says it wasn't saved when the request itself fails, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(fake().client, "rpc").mockImplementation(() => {
      throw new Error("network down");
    });
    expect(await confirmNotificationsPill()).toEqual({ saved: false });
  });
});
