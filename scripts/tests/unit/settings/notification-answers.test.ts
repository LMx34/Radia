// Settings' device button also answers for the account (NotificationSettings
// in src/features/notifications/settings.tsx), on a pretend device
// (../first-run/live-kit.ts): turning notifications on saves
// notificationsAnswer "on", and turning them off for the device saves
// "declined", so someone who turned them off on purpose isn't asked again. A
// failed save never shows an error.
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationSettings } from "@/features/notifications/settings";
import { device, mount, savedPreferences, saves } from "../first-run/live-kit";
import { resetHooks } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";

vi.mock("react", async (original) => (await import("../first-run/live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("../first-run/live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("../first-run/live-kit")).withClassComponents(await original()));

const ON = { permission: "granted", subscribed: true } as const;

const openSettings = () => {
  resetHooks();
  return mount(
    createElement(NotificationSettings, {
      publicKey: "B".repeat(87),
      switches: { reminder: true, reveal: true, friend_request: true, request_accepted: true, group_add: true, comment: true, golden_record: true, mix: true },
      times: { lastCall: "Saturday 1pm", reminder: "Sunday 10am", reveal: "Sunday 1pm" },
    }),
  );
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  savedPreferences({});
});

describe("turning notifications on or off in Settings", () => {
  it("saves on when they’re turned on", async () => {
    const phone = device();
    const page = await openSettings();
    await page.tap("Turn on notifications");
    expect(phone.subscribed).toBe(true);
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
  });

  it("saves no answer when the phone says no", async () => {
    const phone = device({ reply: "denied" });
    const page = await openSettings();
    await page.tap("Turn on notifications");
    expect(saves()).toEqual([]);
    // Allowed after all, so now it does.
    Object.assign(phone, { permission: "default", reply: "granted" });
    await (await openSettings()).tap("Turn on notifications");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
  });

  it("saves declined when they’re turned off for this device", async () => {
    const phone = device(ON);
    savedPreferences({ notificationsAnswer: "on" });
    const page = await openSettings();
    await page.tap("Turn off on this device");
    expect(phone.subscribed).toBe(false);
    expect(saves()).toEqual([["notificationsAnswer", "declined"]]);
  });

  it("saves no answer when turning them off fails", async () => {
    const phone = device({ ...ON, stuck: true });
    const page = await openSettings();
    await page.tap("Turn off on this device");
    expect(phone.subscribed).toBe(true);
    expect(saves()).toEqual([]);
    // Trying again works, and only then is it an answer.
    phone.stuck = false;
    await page.tap("Turn off on this device");
    expect(saves()).toEqual([["notificationsAnswer", "declined"]]);
  });

  it("shows no error when the answer can’t be saved", async () => {
    fake().answer("rpc:set_my_preference", { error: { code: "XX000", message: "down" } });
    device();
    const page = await openSettings();
    await page.tap("Turn on notifications");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
    expect(page.text()).toContain("Notifications are on for this device.");
    expect(page.text()).not.toMatch(/couldn’t|didn’t save/i);
    await page.tap("Turn off on this device");
    expect(saves().at(-1)).toEqual(["notificationsAnswer", "declined"]);
    expect(page.text()).toContain("Notifications are off on this device.");
    expect(page.text()).not.toMatch(/couldn’t|didn’t save/i);
  });
});
