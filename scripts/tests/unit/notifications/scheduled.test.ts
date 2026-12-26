// The weekly notifications (sendScheduledNotifications in
// src/features/notifications/server.ts): each goes out once, the reminder
// goes only to people who haven't picked, and a send that fails is tried
// again at the next check rather than being recorded as sent.
import { describe, expect, it, vi } from "vitest";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REVEAL = Date.parse("2026-12-06T03:00:00Z");
const HOUR = 3_600_000;
const NO_RECORD_YET = { data: null, error: null };

async function ready() {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:notification_settings", { data: [] }); // nobody has switched anything off
  return loaded;
}

describe("the reveal notification", () => {
  it("goes to everyone's devices once, just after the reveal", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
    expect(await server.sendScheduledNotifications(REVEAL + 5 * 60_000)).toEqual({ reveal: 2 });
    expect(push.reached().sort()).toEqual(["ann", "ben"]);
    expect(fake.argsOf("table:sent_notifications", "insert")).toEqual([
      { kind: "reveal", reveal_at: new Date(REVEAL).toISOString() },
    ]);
  });

  it("isn't sent again once recorded", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", { error: { code: "23505", message: "duplicate key" } });
    expect(await server.sendScheduledNotifications(REVEAL + 20 * 60_000)).toEqual({ reveal: "already sent" });
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("is tried again at the next check when the devices couldn't be read", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "database down" } });
    await expect(server.sendScheduledNotifications(REVEAL + 5 * 60_000)).rejects.toThrow(/devices/);
    // The "sent" record is taken away again, so the next check sends it.
    expect(fake.argsOf("table:sent_notifications", "match")).toEqual([
      { kind: "reveal", reveal_at: new Date(REVEAL).toISOString() },
    ]);
  });

  it("is tried again when the switches couldn't be read", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    fake.answer("table:notification_settings", { error: { code: "XX000", message: "database down" } });
    await expect(server.sendScheduledNotifications(REVEAL + 5 * 60_000)).rejects.toThrow(/settings/);
    expect(fake.wasCalled("table:sent_notifications")).toBe(true);
    expect(fake.argsOf("table:sent_notifications", "match")).toBeDefined();
  });

  it("is tried again when notifications aren't set up", async () => {
    const { server, fake } = await loadNotifications();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("rpc:notification_keys", { data: [] });
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    await expect(server.sendScheduledNotifications(REVEAL + 5 * 60_000)).rejects.toThrow(/set up/);
    expect(fake.argsOf("table:sent_notifications", "match")).toBeDefined();
  });

  it("stops if it can't record that it's sending (so it can never go twice)", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", { error: { code: "XX000", message: "down" } });
    await expect(server.sendScheduledNotifications(REVEAL + 5 * 60_000)).rejects.toThrow(/record/);
    expect(push.fetchMock).not.toHaveBeenCalled();
  });
});

describe("the reminder", () => {
  const reminderTime = REVEAL - 3 * HOUR + 5 * 60_000;

  it("goes only to people with a device who haven't picked for the coming reveal", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer(
      "table:push_subscriptions",
      { data: [{ user_id: ANN }, { user_id: ANN }, { user_id: BEN }] }, // who has a device
      { data: [device("ann", ANN)] }, // their devices
    );
    fake.answer("table:picks", { data: [{ user_id: BEN }] });
    expect(await server.sendScheduledNotifications(reminderTime)).toEqual({ reminder: 1 });
    expect(push.reached()).toEqual(["ann"]);
    expect(fake.argsOf("table:picks", "eq")).toEqual(["reveal_at", new Date(REVEAL).toISOString()]);
    expect(fake.callsFor("table:push_subscriptions").find((call) => call.method === "in")?.args).toEqual(["user_id", [ANN]]);
  });

  it("expires when the reveal happens", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    await server.sendScheduledNotifications(reminderTime);
    expect(push.headersFor("ann").TTL).toBe(String(Math.floor((REVEAL - reminderTime) / 1000)));
  });

  it("is sent to nobody (and recorded) when everyone has picked", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] });
    fake.answer("table:picks", { data: [{ user_id: ANN }] });
    expect(await server.sendScheduledNotifications(reminderTime)).toEqual({ reminder: 0 });
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.argsOf("table:sent_notifications", "match")).toBeUndefined();
  });

  it("is tried again when the picks couldn't be read", async () => {
    const { server, fake } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] });
    fake.answer("table:picks", { error: { code: "XX000", message: "down" } });
    await expect(server.sendScheduledNotifications(reminderTime)).rejects.toThrow(/picks/);
    expect(fake.argsOf("table:sent_notifications", "match")).toEqual([
      { kind: "reminder", reveal_at: new Date(REVEAL).toISOString() },
    ]);
  });

  it("only goes to the people a test asks for", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }, { user_id: BEN }] }, { data: [device("ben", BEN)] });
    fake.answer("table:picks", { data: [] });
    await server.sendScheduledNotifications(reminderTime, [BEN]);
    expect(fake.argsOf("table:picks", "in")).toEqual(["user_id", [BEN]]);
  });
});

describe("the rest of the week", () => {
  // (With no Midweek Mix prompt due: the fake gives no prompt.)
  it("sends nothing", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    expect(await server.sendScheduledNotifications(REVEAL - 2 * 24 * HOUR)).toEqual({});
    expect(fake.wasCalled("table:sent_notifications")).toBe(false);
    expect(push.fetchMock).not.toHaveBeenCalled();
  });
});
