// The Midweek Mix notifications (/feature more-notifications): "out" from
// 8am the morning after a prompt opens until it closes, quoting the prompt,
// and "closed" from the moment it closes, for 12 hours (Lewis, 30 December 2026),
// once per prompt, to everyone with the "mix" switch on. MESSAGES.mixOpen,
// MESSAGES.mixClosed, morningAfter, mixNotificationsDue and
// sendScheduledNotifications in src/features/notifications/server.ts, and
// the switch (setNotificationSwitch in src/features/notifications/actions.ts).
import { describe, expect, it, vi } from "vitest";
import { setNotificationSwitch } from "@/features/notifications/actions";
import {
  MESSAGES,
  mixNotificationsDue,
  morningAfter,
  NOTIFICATION_KINDS,
  type MixPromptTimes,
  type NotificationKind,
} from "@/features/notifications/server";
import { fake as currentFake, resetFake } from "../support/fake-supabase";
import { device, fakePushServices, keysRow, loadNotifications } from "./helpers";
import { readableDevice, sentTo } from "./read-push";

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NO_RECORD_YET = { data: null, error: null };
const ALREADY_SENT = { error: { code: "23505", message: "duplicate key" } };

// A real prompt: opens Tuesday 8 December 2026 00:00 and closes Friday 11
// December 23:59:59, Brisbane time (UTC+10), as the database stores them.
const OPENS_AT = "2026-12-07T14:00:00+00:00";
const CLOSES_AT = "2026-12-11T13:59:59+00:00";
const PROMPT: MixPromptTimes = {
  id: "11111111-aaaa-4aaa-8aaa-111111111111",
  prompt: "A song for a rainy day",
  opens_at: OPENS_AT,
  closes_at: CLOSES_AT,
};
// The next week's prompt.
const NEXT_PROMPT: MixPromptTimes = {
  id: "22222222-aaaa-4aaa-8aaa-222222222222",
  prompt: "Your go-to karaoke song",
  opens_at: "2026-12-14T14:00:00+00:00",
  closes_at: "2026-12-18T13:59:59+00:00",
};
const OPENS = Date.parse(OPENS_AT);
const CLOSES = Date.parse(CLOSES_AT);
const TUESDAY_8AM = Date.parse("2026-12-07T22:00:00Z");
const WEDNESDAY_10AM = Date.parse("2026-12-09T00:00:00Z");
const FRIDAY_8AM = Date.parse("2026-12-10T22:00:00Z");
const SATURDAY_MIDNIGHT = Date.parse("2026-12-11T14:00:00Z"); // the timer's first check after it closes
const SATURDAY_8AM = Date.parse("2026-12-11T22:00:00Z");

const openText = (prompt: string) => ({
  title: "Radia",
  body: `Midweek Mix is out! Submit your answer to the prompt: “${prompt}”`,
  url: "/mix",
  tag: "mix-open",
});
const CLOSED_TEXT = {
  title: "Midweek Mix",
  body: "Submissions have closed. Check out what your friends answered.",
  url: "/mix",
  tag: "mix-closed",
};

describe("the Midweek Mix notifications' text", () => {
  it("says the mix is out, quoting the prompt, and opens the mix", () => {
    expect(MESSAGES.mixOpen("A song for a rainy day")).toEqual(openText("A song for a rainy day"));
  });

  it("says submissions have closed, headed Midweek Mix, and opens the mix", () => {
    expect(MESSAGES.mixClosed()).toEqual(CLOSED_TEXT);
  });

  it("shows the prompt on one line: runs of spaces and line breaks become one space, trimmed", () => {
    const written = "  Your   go-to\n\nkaraoke\r\nsong \t ";
    expect(MESSAGES.mixOpen(written)).toEqual(openText("Your go-to karaoke song"));
  });

  it("shows quotation marks as written", () => {
    const written = `The "guilty pleasure" you’d never admit to, or 'that' song`;
    expect(MESSAGES.mixOpen(written)).toEqual(openText(written));
  });

  it("keeps a 200-character prompt whole", () => {
    const longest = `${"Song ".repeat(39)}abcde`;
    expect(longest).toHaveLength(200);
    expect(MESSAGES.mixOpen(longest)).toEqual(openText(longest));
  });
});

describe("the morning after (morningAfter)", () => {
  it("is 8am Brisbane on the same day for a time before 8am", () => {
    expect(morningAfter(OPENS)).toBe(TUESDAY_8AM); // Tuesday 00:00
    expect(morningAfter(TUESDAY_8AM - 1)).toBe(TUESDAY_8AM);
  });

  it("is the time itself at exactly 8am", () => {
    expect(morningAfter(TUESDAY_8AM)).toBe(TUESDAY_8AM);
  });

  it("is 8am the next day for a time after 8am", () => {
    expect(morningAfter(TUESDAY_8AM + 1)).toBe(TUESDAY_8AM + DAY);
    expect(morningAfter(CLOSES)).toBe(SATURDAY_8AM); // Friday 23:59:59
    expect(morningAfter(Date.parse("2026-12-08T05:00:00Z"))).toBe(TUESDAY_8AM + DAY); // Tuesday 3pm
  });
});

describe("which Midweek Mix notifications are due (mixNotificationsDue)", () => {
  it("'out' is due from 8am the morning after it opens", () => {
    expect(mixNotificationsDue(PROMPT, TUESDAY_8AM)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(PROMPT, TUESDAY_8AM - 1)).toEqual({});
    expect(mixNotificationsDue(PROMPT, OPENS)).toEqual({});
  });

  it("'out' stays due until it closes, and no longer", () => {
    expect(mixNotificationsDue(PROMPT, WEDNESDAY_10AM)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(PROMPT, CLOSES - 1)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(PROMPT, FRIDAY_8AM)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(PROMPT, CLOSES)).not.toHaveProperty("open");
  });

  it("'closed' is due from the moment it closes, for 12 hours", () => {
    expect(mixNotificationsDue(PROMPT, CLOSES - 1)).not.toHaveProperty("closed");
    expect(mixNotificationsDue(PROMPT, CLOSES)).toEqual({ closed: PROMPT });
    expect(mixNotificationsDue(PROMPT, SATURDAY_MIDNIGHT)).toEqual({ closed: PROMPT });
    expect(mixNotificationsDue(PROMPT, CLOSES + 12 * HOUR - 1)).toEqual({ closed: PROMPT });
    expect(mixNotificationsDue(PROMPT, CLOSES + 12 * HOUR)).toEqual({});
  });

  it("gives no stale 'closed' on the Saturday afternoon after a Friday close", () => {
    expect(mixNotificationsDue(PROMPT, SATURDAY_MIDNIGHT)).toEqual({ closed: PROMPT });
    expect(mixNotificationsDue(PROMPT, Date.parse("2026-12-12T04:00:00Z"))).toEqual({}); // Saturday 2pm
  });

  it("is nothing without a prompt, or for a prompt missing either time", () => {
    expect(mixNotificationsDue(PROMPT, WEDNESDAY_10AM)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(null, WEDNESDAY_10AM)).toEqual({});
    expect(mixNotificationsDue({ ...PROMPT, opens_at: null }, WEDNESDAY_10AM)).toEqual({});
    expect(mixNotificationsDue({ ...PROMPT, closes_at: null }, WEDNESDAY_10AM)).toEqual({});
    expect(mixNotificationsDue({ ...PROMPT, opens_at: null }, SATURDAY_MIDNIGHT)).toEqual({});
    expect(mixNotificationsDue({ ...PROMPT, closes_at: null }, SATURDAY_MIDNIGHT)).toEqual({});
  });

  it("is nothing for a prompt that hasn't opened yet", () => {
    expect(mixNotificationsDue(PROMPT, WEDNESDAY_10AM)).toEqual({ open: PROMPT });
    expect(mixNotificationsDue(NEXT_PROMPT, WEDNESDAY_10AM)).toEqual({});
    expect(mixNotificationsDue(NEXT_PROMPT, SATURDAY_MIDNIGHT)).toEqual({});
  });

  it("gives a test prompt open for one afternoon no 'out', and its 'closed' as it closes", () => {
    const test: MixPromptTimes = {
      id: "33333333-aaaa-4aaa-8aaa-333333333333",
      prompt: "Test prompt",
      opens_at: "2026-12-08T05:00:00+00:00", // Tuesday 3pm
      closes_at: "2026-12-08T05:10:00+00:00", // Tuesday 3:10pm
    };
    expect(mixNotificationsDue(test, Date.parse("2026-12-08T05:05:00Z"))).toEqual({});
    expect(mixNotificationsDue(test, Date.parse("2026-12-08T05:10:00Z"))).toEqual({ closed: test });
    expect(mixNotificationsDue(test, Date.parse("2026-12-08T17:10:00Z"))).toEqual({}); // 12 hours later
  });
});

async function ready(prompt: MixPromptTimes | null) {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:notification_settings", { data: [] }); // nobody has switched anything off
  loaded.fake.answer("table:mix_prompts", { data: prompt });
  return loaded;
}

const inserts = (fake: Awaited<ReturnType<typeof ready>>["fake"]) =>
  fake.callsFor("table:sent_notifications").filter((call) => call.method === "insert");

describe("sending the Midweek Mix notifications", () => {
  it("sends 'out' to everyone's devices while it's due, quoting the current prompt", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    const annPhone = readableDevice("ann", ANN);
    const benPhone = readableDevice("ben", BEN);
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [annPhone.row, benPhone.row] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 2 });
    expect(push.reached().sort()).toEqual(["ann", "ben"]);
    expect(sentTo(push.fetchMock, annPhone)).toEqual(openText(PROMPT.prompt));
    expect(sentTo(push.fetchMock, benPhone)).toEqual(openText(PROMPT.prompt));
  });

  it("sends 'closed' at the first check after it closes", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    const annPhone = readableDevice("ann", ANN);
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [annPhone.row] });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: 1 });
    expect(sentTo(push.fetchMock, annPhone)).toEqual(CLOSED_TEXT);
  });

  it("follows the Midweek Mix switch", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
    fake.answer("table:notification_settings", { data: [{ user_id: BEN }] }); // Ben switched the mix off
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 1 });
    expect(push.reached()).toEqual(["ann"]);
    expect(fake.argsOf("table:notification_settings", "eq")).toEqual(["mix", false]);
  });

  it("'closed' follows the Midweek Mix switch too", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
    fake.answer("table:notification_settings", { data: [{ user_id: ANN }] });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: 1 });
    expect(push.reached()).toEqual(["ben"]);
    expect(fake.argsOf("table:notification_settings", "eq")).toEqual(["mix", false]);
  });

  it("lets 'out' expire when the prompt closes", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    await server.sendScheduledNotifications(WEDNESDAY_10AM);
    expect(push.headersFor("ann").TTL).toBe(String(Math.floor((CLOSES - WEDNESDAY_10AM) / 1000)));
  });

  it("records each one before sending it", async () => {
    const { server, fake } = await ready(PROMPT);
    const recordedWhenSent: boolean[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        recordedWhenSent.push(inserts(fake).length > 0);
        return new Response(null, { status: 201 });
      }),
    );
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 1 });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: 1 });
    expect(recordedWhenSent).toEqual([true, true]);
  });

  it("sends each one only once per prompt ('already sent' once recorded)", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    fake.answer("table:sent_notifications", ALREADY_SENT);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: "already sent" });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: "already sent" });
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("records 'out' and 'closed' separately, and separately for each prompt", async () => {
    const { server, fake } = await ready(PROMPT);
    fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 0 });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: 0 });
    fake.answer("table:mix_prompts", { data: NEXT_PROMPT });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM + 7 * DAY)).toEqual({ mixOpen: 0 });
    const records = inserts(fake).map((call) => JSON.stringify(call.args[0]));
    expect(records).toHaveLength(3);
    expect(new Set(records).size).toBe(3);
  });

  describe("is tried again at the next check (the record is removed and the check fails)", () => {
    const removedRecord = (calls: { method: string }[]) => calls.some((call) => call.method === "delete");

    it("when notifications aren't set up", async () => {
      const { server, fake } = await ready(PROMPT);
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("rpc:notification_keys", { data: [] });
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
      expect(await server.sendScheduledNotifications(WEDNESDAY_10AM).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(inserts(fake)).toHaveLength(1);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });

    it("when the devices couldn't be read", async () => {
      const { server, fake } = await ready(PROMPT);
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { error: { code: "XX000", message: "database down" } });
      expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(inserts(fake)).toHaveLength(1);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });

    it("when the switches couldn't be read", async () => {
      const { server, fake } = await ready(PROMPT);
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
      fake.answer("table:notification_settings", { error: { code: "XX000", message: "database down" } });
      expect(await server.sendScheduledNotifications(WEDNESDAY_10AM).catch((error: unknown) => error)).toBeInstanceOf(Error);
      expect(inserts(fake)).toHaveLength(1);
      expect(removedRecord(fake.callsFor("table:sent_notifications"))).toBe(true);
    });
  });

  it("sends nothing about the mix with no prompt, or outside its times", async () => {
    const { server, fake } = await ready(PROMPT);
    const push = fakePushServices();
    fake.answer("table:sent_notifications", NO_RECORD_YET);
    fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 1 });

    expect(await server.sendScheduledNotifications(TUESDAY_8AM - 15 * MINUTE)).toEqual({});
    expect(await server.sendScheduledNotifications(Date.parse("2026-12-12T02:00:00Z"))).toEqual({}); // Saturday noon
    fake.answer("table:mix_prompts", { data: null });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({});
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({});
    expect(push.reached()).toEqual(["ann"]);
    expect(inserts(fake)).toHaveLength(1);
  });

  it("still sends the reveal and the last call if the prompt can't be looked up, and records nothing about the mix", async () => {
    const REVEAL = Date.parse("2026-12-06T03:00:00Z");

    // At the reveal.
    {
      resetFake();
      const { server, fake } = await ready(null);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const push = fakePushServices();
      fake.answer("table:mix_prompts", { error: { code: "XX000", message: "database down" } });
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [device("ann", ANN), device("ben", BEN)] });
      const outcome = await server.sendScheduledNotifications(REVEAL + 5 * MINUTE).catch((error: unknown) => error);
      if (!(outcome instanceof Error)) expect(outcome).toEqual({ reveal: 2 });
      expect(push.reached().sort()).toEqual(["ann", "ben"]);
      expect(inserts(fake).map((call) => call.args[0])).toEqual([
        { kind: "reveal", reveal_at: new Date(REVEAL).toISOString() },
      ]);
    }

    // At the last call (Saturday 2pm before the next reveal).
    {
      resetFake();
      const { server, fake } = await ready(null);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const push = fakePushServices();
      fake.answer("table:mix_prompts", { error: { code: "XX000", message: "database down" } });
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [{ user_id: ANN }] }, { data: [device("ann", ANN)] });
      fake.answer("table:picks", { data: [] });
      const outcome = await server
        .sendScheduledNotifications(REVEAL + 7 * DAY - 23 * HOUR)
        .catch((error: unknown) => error);
      if (!(outcome instanceof Error)) expect(outcome).toEqual({ lastCall: 1 });
      expect(push.reached()).toEqual(["ann"]);
      expect(inserts(fake)).toHaveLength(1);
    }

    // On a Wednesday, when the mix might have been due: nothing sent or recorded.
    {
      resetFake();
      const { server, fake } = await ready(null);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const push = fakePushServices();
      fake.answer("table:mix_prompts", { error: { code: "XX000", message: "database down" } });
      fake.answer("table:sent_notifications", NO_RECORD_YET);
      fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
      const outcome = await server.sendScheduledNotifications(WEDNESDAY_10AM).catch((error: unknown) => error);
      if (!(outcome instanceof Error)) expect(outcome).toEqual({});
      expect(push.fetchMock).not.toHaveBeenCalled();
      expect(inserts(fake)).toHaveLength(0);
    }
  });
});

describe("the Midweek Mix switch", () => {
  it("is one of the kinds people can switch", () => {
    expect(NOTIFICATION_KINDS).toContain("mix");
  });

  it("can be switched off and on", async () => {
    expect(await setNotificationSwitch("mix" as NotificationKind, false)).toEqual({ ok: true });
    expect(currentFake().argsOf("rpc:set_notification_setting", "rpc")).toEqual([{ p_kind: "mix", p_on: false }]);
    expect(await setNotificationSwitch("mix" as NotificationKind, true)).toEqual({ ok: true });
  });
});
