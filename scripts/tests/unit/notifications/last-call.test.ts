// The last call (/feature more-notifications): a notification 24 hours
// before the Sunday 1pm reveal, only to people who haven't picked yet, from
// Saturday 1pm until the Sunday 10am reminder takes over. MESSAGES.lastCall,
// lastCallDue and sendScheduledNotifications in
// src/features/notifications/server.ts.
import { describe, expect, it, vi } from "vitest";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { dueNotifications, lastCallDue, MESSAGES } from "@/features/notifications/server";
import { weeklyTimesAround } from "@/features/reveal/weekly-time";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";
import { readableDevice, sentTo } from "./read-push";

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REVEAL = Date.parse("2026-12-06T03:00:00Z"); // Sunday 6 December, 1pm Brisbane
const LAST_CALL_FROM = REVEAL - 24 * HOUR; // Saturday 1pm Brisbane
const REMINDER_AT = REVEAL - REMINDER_HOURS_BEFORE_REVEAL * HOUR; // Sunday 10am Brisbane
const NO_RECORD_YET = { data: null, error: null };
const ALREADY_SENT = { error: { code: "23505", message: "duplicate key" } };

const LAST_CALL_TEXT = {
  title: "Radia",
  body: "There are less than 24 hours left until the final reveal. Get your picks in now.",
  url: "/pick",
  tag: "last-call",
};

async function ready() {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:notification_settings", { data: [] }); // nobody has switched anything off
  return loaded;
}

describe("the last call's text", () => {
  it("says there are less than 24 hours left, and opens the song picker", () => {
    expect(MESSAGES.lastCall()).toEqual(LAST_CALL_TEXT);
  });
});

describe("when the last call is due (lastCallDue)", () => {
  it("is due from exactly 24 hours before the reveal, for that reveal", () => {
    expect(lastCallDue(LAST_CALL_FROM, REVEAL)).toBe(REVEAL);
    expect(lastCallDue(LAST_CALL_FROM - 1, REVEAL)).toBeUndefined();
  });

  it("stays due until the Sunday reminder takes over, and isn't due at exactly 3 hours before", () => {
    expect(lastCallDue(REMINDER_AT - 1, REVEAL)).toBe(REVEAL);
    expect(lastCallDue(REMINDER_AT, REVEAL)).toBeUndefined();
    expect(lastCallDue(REVEAL - 30 * MINUTE, REVEAL)).toBeUndefined();
    expect(lastCallDue(REVEAL, REVEAL)).toBeUndefined();
  });

  it("isn't limited to an hour, so a late check (or the first after it ships) still finds it", () => {
    expect(lastCallDue(LAST_CALL_FROM + HOUR, REVEAL)).toBe(REVEAL);
    expect(lastCallDue(LAST_CALL_FROM + 5 * HOUR + 17 * MINUTE, REVEAL)).toBe(REVEAL);
    expect(lastCallDue(REVEAL - 4 * HOUR, REVEAL)).toBe(REVEAL);
  });

  it("isn't due earlier in the week", () => {
    expect(lastCallDue(LAST_CALL_FROM + HOUR, REVEAL)).toBe(REVEAL);
    expect(lastCallDue(REVEAL - 2 * 24 * HOUR, REVEAL)).toBeUndefined();
    expect(lastCallDue(REVEAL - 7 * 24 * HOUR + HOUR, REVEAL)).toBeUndefined();
  });

  it("over a whole week, checked every 15 minutes, is due at every check from Saturday 1pm to Sunday 10am", () => {
    const weekStart = REVEAL - 7 * 24 * HOUR;
    let due = 0;
    for (let now = weekStart; now < REVEAL; now += 15 * MINUTE) {
      const { next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
      const found = lastCallDue(now, next);
      if (found !== undefined) {
        due += 1;
        expect(found).toBe(REVEAL);
        expect(now >= LAST_CALL_FROM && now < REMINDER_AT).toBe(true);
      }
    }
    expect(due).toBe(((24 - REMINDER_HOURS_BEFORE_REVEAL) * HOUR) / (15 * MINUTE));
  });

  it("leaves the reveal and reminder timings exactly as they were", () => {
    const previous = REVEAL - 7 * 24 * HOUR;
    expect(lastCallDue(LAST_CALL_FROM, REVEAL)).toBe(REVEAL);
    expect(dueNotifications(LAST_CALL_FROM, previous, REVEAL, REMINDER_HOURS_BEFORE_REVEAL)).toEqual({});
    expect(dueNotifications(REMINDER_AT, previous, REVEAL, REMINDER_HOURS_BEFORE_REVEAL)).toEqual({ reminder: REVEAL });
  });
});

describe("sending the last call", () => {
  const saturdayCheck = LAST_CALL_FROM + 5 * MINUTE;

  it("goes only to people with a device who haven't picked for the coming reveal, with the last call's text", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    const annPhone = readableDevice("ann", ANN);
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer(
      "table:push_subscriptions",
      { data: [{ user_id: ANN }, { user_id: ANN }, { user_id: BEN }] }, // who has a device
      { data: [annPhone.row] }, // their devices
    );
    fake.answer("table:picks", { data: [{ user_id: BEN }] });
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 1 });
    expect(push.reached()).toEqual(["ann"]);
    expect(sentTo(push.fetchMock, annPhone)).toEqual(LAST_CALL_TEXT);
    expect(fake.argsOf("table:picks", "eq")).toEqual(["reveal_at", new Date(REVEAL).toISOString()]);
  });

  it("is sent at the first check after it ships on a Saturday afternoon, however late", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    expect(await server.sendScheduledNotifications(LAST_CALL_FROM + 6 * HOUR + 40 * MINUTE)).toEqual({ lastCall: 1 });
  });

  it("follows the reminder switch", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer(
      "table:push_subscriptions",
      { data: [{ user_id: ANN }, { user_id: BEN }] },
      { data: [device("ann", ANN), device("ben", BEN)] },
    );
    fake.answer("table:picks", { data: [] });
    fake.answer("table:notification_settings", { data: [{ user_id: BEN }] }); // Ben switched reminders off
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 1 });
    expect(push.reached()).toEqual(["ann"]);
    expect(fake.argsOf("table:notification_settings", "eq")).toEqual(["reminder", false]);
  });

  it("expires when the reveal happens", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    await server.sendScheduledNotifications(saturdayCheck);
    expect(push.headersFor("ann").TTL).toBe(String(Math.floor((REVEAL - saturdayCheck) / 1000)));
  });

  it("is recorded before anything is sent", async () => {
    const { server, fake } = await ready();
    const recordedWhenSent: boolean[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        recordedWhenSent.push(fake.callsFor("table:sent_notifications").some((call) => call.method === "insert"));
        return new Response(null, { status: 201 });
      }),
    );
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 1 });
    expect(recordedWhenSent).toEqual([true]);
  });

  it("isn't sent again once recorded for that reveal (a second check, or two at once)", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", ALREADY_SENT);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    expect(await server.sendScheduledNotifications(saturdayCheck + 15 * MINUTE)).toEqual({ lastCall: "already sent" });
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("is recorded once per reveal, separately from the reminder and the reveal", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [] });
    fake.answer("table:picks", { data: [] });
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 0 });
    expect(await server.sendScheduledNotifications(saturdayCheck + 7 * 24 * HOUR)).toEqual({ lastCall: 0 });
    const [thisWeek, nextWeek] = fake.callsFor("table:sent_notifications").filter((call) => call.method === "insert");
    expect(thisWeek.args[0]).not.toEqual(nextWeek.args[0]);
    for (const other of [
      { kind: "reminder", reveal_at: new Date(REVEAL).toISOString() },
      { kind: "reveal", reveal_at: new Date(REVEAL).toISOString() },
    ]) {
      expect(thisWeek.args[0]).not.toEqual(other);
    }
  });

  it("is sent to nobody (and stays recorded) when everyone has picked", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] });
    fake.answer("table:picks", { data: [{ user_id: ANN }] });
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 0 });
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.wasCalled("table:sent_notifications")).toBe(true);
    expect(fake.callsFor("table:sent_notifications").some((call) => call.method === "delete")).toBe(false);
  });

  describe("is tried again at the next check (the record is removed and the check fails)", () => {
    const removedRecord = (calls: { method: string }[]) => calls.some((call) => call.method === "delete");

    it("when notifications aren't set up", async () => {
      const { server, fake } = await loadNotifications();
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("rpc:notification_keys", { data: [] });
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
      fake.answer("table:picks", { data: [] });
      expect(await server.sendScheduledNotifications(saturdayCheck).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(fake.wasCalled("table:sent_notifications")).toBe(true);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });

    it("when the devices couldn't be read", async () => {
      const { server, fake } = await ready();
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "database down" } });
      fake.answer("table:picks", { data: [] });
      expect(await server.sendScheduledNotifications(saturdayCheck).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(fake.wasCalled("table:sent_notifications")).toBe(true);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });

    it("when the switches couldn't be read", async () => {
      const { server, fake } = await ready();
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
      fake.answer("table:picks", { data: [] });
      fake.answer("table:notification_settings", { error: { code: "XX000", message: "database down" } });
      expect(await server.sendScheduledNotifications(saturdayCheck).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(fake.wasCalled("table:sent_notifications")).toBe(true);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });

    it("when the picks couldn't be read", async () => {
      const { server, fake } = await ready();
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
      fake.answer("table:picks", { error: { code: "XX000", message: "down" } });
      expect(await server.sendScheduledNotifications(saturdayCheck).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(fake.wasCalled("table:sent_notifications")).toBe(true);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });
  });

  it("shipped on a Saturday afternoon: sent once, then 'already sent', and the Sunday reminder still goes", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });

    fake.answer("table:sent_notifications", NO_RECORD_YET);
    expect(await server.sendScheduledNotifications(LAST_CALL_FROM + 3 * HOUR)).toEqual({ lastCall: 1 });

    fake.answer("table:sent_notifications", ALREADY_SENT);
    expect(await server.sendScheduledNotifications(LAST_CALL_FROM + 3 * HOUR + 15 * MINUTE)).toEqual({
      lastCall: "already sent",
    });
    expect(await server.sendScheduledNotifications(REMINDER_AT - 15 * MINUTE)).toEqual({ lastCall: "already sent" });

    // Sunday 10am: the reminder, and no more last call.
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann2", ANN)] });
    expect(await server.sendScheduledNotifications(REMINDER_AT + 5 * MINUTE)).toEqual({ reminder: 1 });
    expect(push.reached()).toEqual(["ann", "ann2"]);
  });

  it("goes on Saturday, but from Sunday 10am only the reminder does (so shipping after then means no last call)", async () => {
    const { server, fake } = await ready();
    fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    fake.answer("table:picks", { data: [] });
    expect(await server.sendScheduledNotifications(saturdayCheck)).toEqual({ lastCall: 1 });
    fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
    expect(await server.sendScheduledNotifications(REMINDER_AT)).toEqual({ reminder: 1 });
    expect(await server.sendScheduledNotifications(REMINDER_AT + 2 * HOUR)).toEqual({});
  });
});
