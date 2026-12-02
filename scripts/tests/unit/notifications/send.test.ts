// Sending notifications (sendNotifications and getNotificationKeys in
// src/features/notifications/server.ts), with the database and the
// notification services faked: the switches, devices that have gone, and
// what's sent.
import { describe, expect, it, vi } from "vitest";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const message = { title: "Radia", body: "Hello", url: "/feed", tag: "t" };

async function ready() {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:notification_settings", { data: [] }); // nobody has switched anything off
  return loaded;
}

describe("sendNotifications", () => {
  it("does nothing for nobody", async () => {
    const { server, fake } = await ready();
    expect(await server.sendNotifications([], "reveal", message)).toBe(0);
    expect(fake.calls).toEqual([]);
  });

  it("reaches every device of the people asked about", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:push_subscriptions", { data: [device("ann-phone", ANN), device("ann-laptop", ANN), device("ben-phone", BEN)] });
    expect(await server.sendNotifications([ANN, BEN], "friend_request", message)).toBe(3);
    expect(push.reached().sort()).toEqual(["ann-laptop", "ann-phone", "ben-phone"]);
    expect(fake.argsOf("table:push_subscriptions", "in")).toEqual(["user_id", [ANN, BEN]]);
  });

  it("skips people who've switched that kind off", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
    fake.answer("table:notification_settings", { data: [{ user_id: BEN }] });
    expect(await server.sendNotifications("everyone", "reveal", message)).toBe(1);
    expect(push.reached()).toEqual(["ann"]);
    expect(fake.argsOf("table:notification_settings", "eq")).toEqual(["reveal", false]);
  });

  it("ignores the switches for the test button", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    fake.answer("table:notification_settings", { data: [{ user_id: ANN }] });
    expect(await server.sendNotifications([ANN], "test", message)).toBe(1);
    expect(fake.wasCalled("table:notification_settings")).toBe(false);
  });

  it("forgets devices whose service says they've gone, and keeps the rest", async () => {
    const { server, fake } = await ready();
    fakePushServices({ gone: 410, missing: 404, busy: 500, offline: "throw" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("table:push_subscriptions", {
      data: [device("ok", ANN), device("gone", ANN), device("missing", BEN), device("busy", BEN), device("offline", BEN)],
    });
    expect(await server.sendNotifications("everyone", "reveal", message)).toBe(1);
    const deleted = fake.callsFor("table:push_subscriptions").find((call) => call.method === "in" && call.args[0] === "endpoint");
    expect(deleted?.args).toEqual(["endpoint", ["https://push.test/gone", "https://push.test/missing"]]);
  });

  it("sends an encrypted message, signed by Radia, with a time to live that's never negative", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    await server.sendNotifications([ANN], "reminder", message, { timeToLiveSeconds: -30 });
    const headers = push.headersFor("ann");
    expect(headers.TTL).toBe("0");
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain("content-length");
    const [, init] = push.fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(Buffer.from(init.body as Uint8Array).toString()).not.toContain("Hello");
  });

  it("gives 0, without throwing, when the devices can't be read", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "down" } });
    expect(await server.sendNotifications([ANN], "friend_request", message)).toBe(0);
  });

  it("gives 0 when notifications aren't set up", async () => {
    const { server, fake } = await loadNotifications();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("rpc:notification_keys", { data: [] });
    expect(await server.sendNotifications([ANN], "friend_request", message)).toBe(0);
    expect(fake.wasCalled("table:push_subscriptions")).toBe(false);
  });
});

describe("getNotificationKeys", () => {
  it("reads the keys once, then remembers them", async () => {
    const { server, fake } = await ready();
    const first = await server.getNotificationKeys();
    await server.getNotificationKeys();
    expect(first).toEqual({ publicKey: keysRow.vapid_public_key, privateKey: keysRow.vapid_private_key, cronSecret: keysRow.cron_secret });
    expect(fake.callsFor("rpc:notification_keys").length).toBe(1);
  });

  it("tries again later if they weren't there yet", async () => {
    const { server, fake } = await loadNotifications();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("rpc:notification_keys", { data: [{ ...keysRow, cron_secret: null }] }, { data: [keysRow] });
    expect(await server.getNotificationKeys()).toBeNull();
    expect(await server.getNotificationKeys()).toMatchObject({ cronSecret: keysRow.cron_secret });
  });

  it("tries again later if reading them failed", async () => {
    const { server, fake } = await loadNotifications();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("rpc:notification_keys", { error: { code: "XX000", message: "down" } }, { data: [keysRow] });
    expect(await server.getNotificationKeys()).toBeNull();
    expect(await server.getNotificationKeys()).not.toBeNull();
  });
});
