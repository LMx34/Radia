// Notifications in Settings (src/features/notifications/actions.ts): the
// switches and devices. These are called straight from the browser, so they
// must cope with anything being sent.
import { describe, expect, it, vi } from "vitest";
import {
  getPushPublicKey,
  removeDevice,
  saveDevice,
  sendTestNotification,
  setNotificationSwitch,
  type DeviceDetails,
} from "@/features/notifications/actions";
import type { NotificationKind } from "@/features/notifications/server";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

describe("the notification switches", () => {
  it("passes on a real switch", async () => {
    expect(await setNotificationSwitch("reveal", false)).toEqual({ ok: true });
    expect(fake().argsOf("rpc:set_notification_setting", "rpc")).toEqual([{ p_kind: "reveal", p_on: false }]);
  });

  it("refuses anything else without asking the database", async () => {
    expect(await setNotificationSwitch("test" as NotificationKind, true)).toEqual({ ok: false });
    expect(await setNotificationSwitch("reveal; drop table" as NotificationKind, true)).toEqual({ ok: false });
    expect(await setNotificationSwitch("reveal", "false" as unknown as boolean)).toEqual({ ok: false });
    expect(fake().wasCalled("rpc:set_notification_setting")).toBe(false);
  });

  it("says when the database refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:set_notification_setting", { error: { code: "42501", message: "no" } });
    expect(await setNotificationSwitch("reminder", true)).toEqual({ ok: false });
  });
});

describe("devices", () => {
  it("passes a device's details on for the database to check", async () => {
    await saveDevice({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: "key", auth: "auth" } });
    expect(fake().argsOf("rpc:save_push_subscription", "rpc")).toEqual([
      { p_endpoint: "https://web.push.apple.com/x", p_p256dh: "key", p_auth: "auth" },
    ]);
  });

  it("copes with missing or odd details rather than crashing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:save_push_subscription", { error: { code: "23514", message: "bad endpoint" } });
    expect(await saveDevice(undefined as unknown as DeviceDetails)).toEqual({ ok: false });
    expect(fake().argsOf("rpc:save_push_subscription", "rpc")).toEqual([{ p_endpoint: "", p_p256dh: "", p_auth: "" }]);
    expect(await removeDevice(undefined as unknown as string)).toEqual({ ok: true });
    expect(fake().argsOf("rpc:remove_push_subscription", "rpc")).toEqual([{ p_endpoint: "" }]);
  });
});

describe("logged out", () => {
  it("every action sends you to log in", async () => {
    signOut();
    await expect(setNotificationSwitch("reveal", true)).rejects.toMatchObject({ url: "/login" });
    await expect(saveDevice({})).rejects.toMatchObject({ url: "/login" });
    await expect(removeDevice("x")).rejects.toMatchObject({ url: "/login" });
    await expect(getPushPublicKey()).rejects.toMatchObject({ url: "/login" });
    await expect(sendTestNotification()).rejects.toMatchObject({ url: "/login" });
    expect(fake().calls).toEqual([]);
  });
});
