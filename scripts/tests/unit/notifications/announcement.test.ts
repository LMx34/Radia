// The one-off announcement (sendAnnouncement in
// src/features/notifications/server.ts): it goes to every device whatever
// its switches say, at most once ever, and a dry run sends and records
// nothing.
import { describe, expect, it, vi } from "vitest";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const RECORDED = { data: null, error: null };

async function ready() {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  // Ben has every kind switched off: the announcement ignores that.
  loaded.fake.answer("table:notification_settings", { data: [{ user_id: BEN }] });
  return loaded;
}

describe("the announcement", () => {
  it("says what Lewis asked for, and opens the Midweek Mix", async () => {
    const { server } = await loadNotifications();
    expect(server.ANNOUNCEMENT.message).toMatchObject({
      title: "Radia",
      body: "A new way to share music, check out the first Midweek Mix!",
      url: "/mix",
    });
  });

  it("is recorded before it's sent, then reaches every device whatever its switches say", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_announcements", RECORDED, RECORDED);
    fake.answer("table:push_subscriptions", {
      data: [device("ann-phone", ANN), device("ben-phone", BEN), device("ben-laptop", BEN)],
    });

    expect(await server.sendAnnouncement()).toEqual({ status: "sent", devices: 3 });
    expect(push.reached().sort()).toEqual(["ann-phone", "ben-laptop", "ben-phone"]);
    expect(fake.wasCalled("table:notification_settings")).toBe(false);

    const order = fake.calls.map((call) => `${call.key} ${call.method}`);
    expect(order.indexOf("table:sent_announcements insert")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("table:sent_announcements insert")).toBeLessThan(order.indexOf("table:push_subscriptions select"));
    expect(fake.argsOf("table:sent_announcements", "insert")).toEqual([{ announcement: server.ANNOUNCEMENT.name }]);
    expect(fake.argsOf("table:sent_announcements", "update")).toEqual([{ devices: 3 }]);
  });

  it("sends nothing when it's already recorded (a second call, a retry, or two at once)", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer(
      "table:sent_announcements",
      { error: { code: "23505", message: "duplicate key" } },
      { data: { devices: 12 } },
    );
    fake.answer("table:push_subscriptions", { data: [device("ann-phone", ANN)] });

    expect(await server.sendAnnouncement()).toEqual({ status: "already sent", devices: 12 });
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.wasCalled("table:push_subscriptions")).toBe(false);
  });

  it("says when the call that recorded it hasn't finished (no device count yet)", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer(
      "table:sent_announcements",
      { error: { code: "23505", message: "duplicate key" } },
      { data: { devices: null } },
    );
    expect(await server.sendAnnouncement()).toEqual({ status: "already sent", devices: null });

    // ...or has already given up, taking its record away.
    fake.answer("table:sent_announcements", { error: { code: "23505", message: "duplicate key" } }, { data: null });
    expect(await server.sendAnnouncement()).toEqual({ status: "already sent", devices: null });
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing, and throws, when it can't be recorded", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_announcements", { error: { code: "XX000", message: "database down" } });
    fake.answer("table:push_subscriptions", { data: [device("ann-phone", ANN)] });

    await expect(server.sendAnnouncement()).rejects.toThrow(/record the announcement/);
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("takes the record away again when sending couldn't start, so a later call can try", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const push = fakePushServices();
    fake.answer("table:sent_announcements", RECORDED, RECORDED);
    fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "database down" } });

    await expect(server.sendAnnouncement()).rejects.toThrow(/devices/);
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.wasCalled("table:sent_announcements")).toBe(true);
    const removal = fake.callsFor("table:sent_announcements").filter((call) => call.method === "delete");
    expect(removal).toHaveLength(1);
    expect(fake.argsOf("table:sent_announcements", "eq")).toEqual(["announcement", server.ANNOUNCEMENT.name]);
  });

  it("keeps the record once delivery has started, even if some devices weren't reached", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakePushServices({ "ben-phone": 500, "ann-phone": "throw" });
    fake.answer("table:sent_announcements", RECORDED, RECORDED);
    fake.answer("table:push_subscriptions", { data: [device("ann-phone", ANN), device("ben-phone", BEN)] });

    expect(await server.sendAnnouncement()).toEqual({ status: "sent", devices: 0 });
    const methods = fake.callsFor("table:sent_announcements").map((call) => call.method);
    expect(methods).not.toContain("delete");
    expect(fake.argsOf("table:sent_announcements", "update")).toEqual([{ devices: 0 }]);
  });

  it("still says it was sent when only the device count couldn't be saved", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakePushServices();
    fake.answer("table:sent_announcements", RECORDED, { error: { code: "XX000", message: "database down" } });
    fake.answer("table:push_subscriptions", { data: [device("ann-phone", ANN)] });

    expect(await server.sendAnnouncement()).toEqual({ status: "sent", devices: 1 });
  });
});

describe("a dry run", () => {
  it("sends and records nothing, and says how many devices it would reach", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:push_subscriptions", { data: [{ endpoint: "a" }, { endpoint: "b" }] });
    fake.answer("table:sent_announcements", { data: null });

    expect(await server.sendAnnouncement({ dryRun: true })).toEqual({ status: "dry run", devices: 2, alreadySent: false });
    expect(push.fetchMock).not.toHaveBeenCalled();
    const methods = fake.callsFor("table:sent_announcements").map((call) => call.method);
    expect(methods).not.toContain("insert");
    expect(methods).not.toContain("update");
    expect(methods).not.toContain("delete");
  });

  it("says when it has already gone", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:push_subscriptions", { data: [] });
    fake.answer("table:sent_announcements", { data: { announcement: "midweek-mix-launch" } });

    expect(await server.sendAnnouncement({ dryRun: true })).toEqual({ status: "dry run", devices: 0, alreadySent: true });
  });

  it("fails when notifications aren't set up, as the real send would", async () => {
    const { server, fake } = await loadNotifications();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("rpc:notification_keys", { data: [] });

    await expect(server.sendAnnouncement({ dryRun: true })).rejects.toThrow(/set up/);
  });

  it("fails when the devices or the record can't be read", async () => {
    const { server, fake } = await ready();
    fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "database down" } });
    fake.answer("table:sent_announcements", { data: null });
    await expect(server.sendAnnouncement({ dryRun: true })).rejects.toThrow(/devices/);

    fake.answer("table:push_subscriptions", { data: [] });
    fake.answer("table:sent_announcements", { error: { code: "XX000", message: "database down" } });
    await expect(server.sendAnnouncement({ dryRun: true })).rejects.toThrow(/check the announcement/);
  });
});
