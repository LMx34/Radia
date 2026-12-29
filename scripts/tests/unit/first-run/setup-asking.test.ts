// Who the first-run setup asks about notifications, and what each answer
// does (FirstRunSetup in src/features/first-run/setup.tsx), on a pretend
// device (./live-kit.ts): it asks wherever this device's notifications are
// off or blocked, unless the account's notificationsAnswer is "declined" or
// "Maybe later" was tapped here within the hour. Answers from before
// everyone was asked again don't count.
import { createElement, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirstRunSetup } from "@/features/first-run/setup";
import { resetHooks } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";
import { device, IPHONE, mount, savedPreferences, saves } from "./live-kit";

vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
// These only work inside Next's own build.
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("next/image", () => ({ default: () => null }));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-30T02:00:00Z");
const OLD_ANSWERS = [
  { notificationsSetup: "done", notificationsPill: "confirmed" },
  { notificationsSetup: "declined" },
];
const NOT_ON = "They’re not on for this device yet";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

// Opens Home: a fresh setup, on the device as it now is.
async function openHome(props: { onClose?: () => void } = {}) {
  resetHooks();
  const page = await mount(createElement(FirstRunSetup as ComponentType<typeof props>, props));
  return {
    ...page,
    // The step showing: "notifications", "home-screen" or null.
    step: () => (page.all((found) => found.type === "dialog")[0]?.props["data-setup-step"] as string | undefined) ?? null,
  };
}

// The step Home shows for these preferences on this device.
async function stepFor(preferences: Record<string, unknown>, phone: Parameters<typeof device>[0] = {}) {
  device(phone);
  savedPreferences(preferences);
  return (await openHome()).step();
}

describe("who the setup asks about notifications", () => {
  it("asks everyone again whose notifications are off, whatever they answered before the reset", async () => {
    for (const old of OLD_ANSWERS) {
      expect(await stepFor(old), "on a computer").toBe("notifications");
      expect(await stepFor(old, { userAgent: IPHONE, homeScreen: true }), "in the Home Screen app").toBe("notifications");
    }
  });

  it("asks again where notifications are blocked", async () => {
    for (const old of OLD_ANSWERS) expect(await stepFor(old, { permission: "denied" })).toBe("notifications");
  });

  it("never asks a device that already has notifications on", async () => {
    const on = { permission: "granted", subscribed: true } as const;
    expect(await stepFor({}, on)).toBeNull();
    expect(await stepFor(OLD_ANSWERS[1], on)).toBeNull();
    // Allowed but not registered isn't on.
    expect(await stepFor(OLD_ANSWERS[1], { permission: "granted" })).toBe("notifications");
  });

  it("stops for an answer of declined, but not for on or later", async () => {
    expect(await stepFor({ notificationsAnswer: "on" })).toBe("notifications");
    expect(await stepFor({ notificationsAnswer: "later" })).toBe("notifications");
    expect(await stepFor({ notificationsAnswer: "declined" })).toBeNull();
    expect(await stepFor({ notificationsAnswer: "declined" }, { permission: "denied" })).toBeNull();
  });

  it("still opens from Show the setup again after declined", async () => {
    expect(await stepFor({ notificationsAnswer: "declined" })).toBeNull();
    expect(await stepFor({ notificationsAnswer: "declined" }, { address: "https://radia.test/?setup=1" })).toBe("notifications");
  });
});

describe("Maybe later", () => {
  const ways = [
    ["the Maybe later button", (page: Awaited<ReturnType<typeof openHome>>) => page.tap("Maybe later")],
    ["Esc or the back gesture", (page: Awaited<ReturnType<typeof openHome>>) => page.cancel()],
  ] as const;

  it.each(ways)("saves later and closes the setup, with %s", async (_way, putOff) => {
    device();
    savedPreferences({});
    const page = await openHome();
    await putOff(page);
    expect(saves()).toEqual([["notificationsAnswer", "later"]]);
    expect(page.step()).toBeNull();
  });

  it.each(ways)("saves later over on but never over declined, with %s", async (_way, putOff) => {
    device({ address: "https://radia.test/?setup=1" });
    savedPreferences({ notificationsAnswer: "on" });
    await putOff(await openHome());
    expect(saves()).toEqual([["notificationsAnswer", "later"]]);

    device({ address: "https://radia.test/?setup=1" });
    savedPreferences({ notificationsAnswer: "declined" });
    const page = await openHome();
    expect(page.step()).toBe("notifications");
    await putOff(page);
    expect(page.step()).toBeNull();
    expect(saves()).toHaveLength(1);
  });

  it("keeps the notifications step away for under an hour", async () => {
    device();
    savedPreferences({});
    const page = await openHome();
    await page.tap("Maybe later");
    savedPreferences({ notificationsAnswer: "later" });
    vi.setSystemTime(NOW + HOUR - 1);
    expect((await openHome()).step()).toBeNull();
    vi.setSystemTime(NOW + HOUR);
    expect((await openHome()).step()).toBe("notifications");
  });

  it("leaves Not now on the Add to Home Screen step at 12 hours, saving no answer", async () => {
    device({ userAgent: IPHONE });
    savedPreferences({});
    const page = await openHome();
    expect(page.step()).toBe("home-screen");
    await page.tap("Not now");
    expect(saves()).toEqual([]);
    vi.setSystemTime(NOW + 12 * HOUR - 1);
    expect((await openHome()).step()).toBeNull();
    vi.setSystemTime(NOW + 12 * HOUR);
    expect((await openHome()).step()).toBe("home-screen");

    // Unlike Maybe later, which is over after one.
    vi.setSystemTime(NOW);
    device();
    await (await openHome()).tap("Maybe later");
    vi.setSystemTime(NOW + HOUR);
    expect((await openHome()).step()).toBe("notifications");
  });
});

describe("the other answers in the setup", () => {
  it("saves on when notifications are turned on", async () => {
    device();
    savedPreferences({});
    const page = await openHome();
    await page.tap("Turn on notifications");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
    expect(page.text()).toContain("You’re all set");
  });

  it("saves declined and closes for Don’t ask me again", async () => {
    device();
    savedPreferences({});
    const page = await openHome();
    await page.tap("Don’t ask me again");
    expect(saves()).toEqual([["notificationsAnswer", "declined"]]);
    expect(page.step()).toBeNull();
  });

  it("saves on and finishes for I’ve already done this when this device has them on", async () => {
    const phone = device();
    savedPreferences({});
    const onClose = vi.fn();
    const page = await openHome({ onClose });
    // Turned on in another tab since the setup opened.
    phone.permission = "granted";
    phone.subscribed = true;
    await page.tap("I’ve already done this");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
    expect(page.step()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saves nothing and says so for I’ve already done this when they’re off here", async () => {
    device();
    savedPreferences({});
    const page = await openHome();
    expect(page.text()).not.toContain(NOT_ON);
    await page.tap("I’ve already done this");
    expect(page.text()).toContain(NOT_ON);
    expect(page.step()).toBe("notifications");
    expect(page.has("Turn on notifications")).toBe(true);
    expect(saves()).toEqual([]);
  });

  it("does the same where they’re blocked", async () => {
    device({ permission: "denied" });
    savedPreferences({});
    const page = await openHome();
    await page.tap("I’ve already done this");
    expect(page.text()).toContain(NOT_ON);
    expect(page.step()).toBe("notifications");
    expect(saves()).toEqual([]);
  });

  it("treats a device whose state can’t be read as not on", async () => {
    const phone = device();
    savedPreferences({});
    const page = await openHome();
    phone.unreadable = true;
    await page.tap("I’ve already done this");
    expect(page.text()).toContain(NOT_ON);
    expect(page.step()).toBe("notifications");
    expect(saves()).toEqual([]);
  });

  it("carries on without an error when an answer can’t be saved", async () => {
    fake().answer("rpc:set_my_preference", { error: { code: "XX000", message: "down" } });
    savedPreferences({});
    for (const [button, answer] of [
      ["Maybe later", "later"],
      ["Don’t ask me again", "declined"],
    ]) {
      device();
      const page = await openHome();
      await page.tap(button);
      expect(saves().at(-1), button).toEqual(["notificationsAnswer", answer]);
      expect(page.step(), button).toBeNull();
    }
    device();
    const page = await openHome();
    await page.tap("Turn on notifications");
    expect(saves().at(-1)).toEqual(["notificationsAnswer", "on"]);
    expect(page.text()).toContain("You’re all set");
    expect(page.text()).not.toMatch(/couldn’t|didn’t save|try again/i);
  });
});
