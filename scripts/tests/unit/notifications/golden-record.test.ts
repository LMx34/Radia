// "Sam made your song their golden record": its words, and the timer's check
// that sends it (MESSAGES.goldenRecord and sendScheduledNotifications in
// src/features/notifications/server.ts). Which choices are due is worked out
// by claim_golden_record_notifications in the database (test:db).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES, NOTIFICATION_KINDS } from "@/features/notifications/server";
import { fakePushServices, keysRow, loadNotifications } from "./helpers";
import { readableDevice } from "./read-push";

const CLAIM = "rpc:claim_golden_record_notifications";
const RELEASE = "rpc:release_golden_record_notifications";
const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const BENS_PICK = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SAM = "56565656-5656-4565-8565-565656565656";
const MIA = "34343434-3434-4343-8343-343434343434";
const TUESDAY = Date.parse("2027-01-05T02:00:00Z"); // nothing else is due
const REVEAL = Date.parse("2027-01-10T03:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DOWN = { code: "XX000", message: "the database is down" };

const choice = (giver: string, name: string, owner = ANN, pick = PICK) => ({ pick_id: pick, owner_id: owner, giver_id: giver, giver_name: name });
const message = (name: string, giver: string, pick = PICK) => ({
  title: "Radia",
  body: `${name} made your song their golden record`,
  url: `/posts/${pick}`,
  tag: `golden-record-${pick}-${giver}`,
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// The app's server with two people's devices, which are given only to whoever
// asks for those people's, and what reached each device.
async function setUp(statuses: Parameters<typeof fakePushServices>[0] = {}) {
  const { server, fake: db } = await loadNotifications();
  const push = fakePushServices(statuses);
  const devices = [readableDevice("ann", ANN), readableDevice("ben", BEN)];
  db.answer("rpc:notification_keys", { data: [keysRow] });
  db.answer("table:notification_settings", { data: [] });
  let broken = false;
  const from = db.client.from.bind(db.client);
  db.client.from = ((table: string) => {
    if (table !== "push_subscriptions") return from(table);
    let people: string[] | null = null;
    const query = {
      select: () => query,
      in: (_: string, ids: string[]) => ((people = ids), query),
      eq: (_: string, id: string) => ((people = [id]), query),
      then: (resolve: (answer: unknown) => unknown) =>
        Promise.resolve(
          broken ? { data: null, error: DOWN } : { data: devices.map(({ row }) => row).filter((row) => !people || people.includes(row.user_id)), error: null },
        ).then(resolve),
    };
    return query;
  }) as never;
  const calls = (key: string) => db.callsFor(key).filter((call) => call.method === "rpc").map((call) => call.args[0] as Record<string, unknown>);
  const sent = (): [string, { tag?: string }][] =>
    push.fetchMock.mock.calls.map((call) => {
      const [url, { body }] = call as unknown as [string, { body: Uint8Array }];
      const device = devices.find((one) => url.endsWith(`/${one.label}`))!;
      return [device.label, device.open(body) as { tag?: string }];
    });
  return { server, db, calls, sent, breakDevices: () => void (broken = true) };
}

describe("the golden record notification", () => {
  it("says who gave it, opens the post and has each giver's own tag", () => {
    expect(MESSAGES.goldenRecord("Sam", PICK, SAM)).toEqual(message("Sam", SAM));
    expect(MESSAGES.goldenRecord("Mia", PICK, MIA).tag).toBe(`golden-record-${PICK}-${MIA}`);
  });

  it("is a kind of its own, with its own switch", () => {
    expect(NOTIFICATION_KINDS).toContain("golden_record");
  });
});

describe("the timer's check", () => {
  it("tells each song's owner, on their own devices only, and says how many it reached", async () => {
    const { server, db, calls, sent } = await setUp();
    db.answer(CLAIM, { data: [choice(SAM, "Sam"), choice(MIA, "Mia", BEN, BENS_PICK)] });
    expect(await server.sendScheduledNotifications(TUESDAY)).toEqual({ goldenRecords: 2 });
    expect(sent()).toHaveLength(2);
    expect(sent()).toEqual(expect.arrayContaining([["ann", message("Sam", SAM)], ["ben", message("Mia", MIA, BENS_PICK)]]));
    expect(calls(CLAIM).map(({ p_now }) => Date.parse(String(p_now)))).toEqual([TUESDAY]);
    expect(calls(RELEASE)).toEqual([]);
  });

  it("sends one for each giver, which stack", async () => {
    const { server, db, sent } = await setUp();
    db.answer(CLAIM, { data: [choice(SAM, "Sam"), choice(MIA, "Mia")] });
    expect(await server.sendScheduledNotifications(TUESDAY)).toEqual({ goldenRecords: 2 });
    expect(sent()).toHaveLength(2);
    expect(sent()).toEqual(expect.arrayContaining([["ann", message("Sam", SAM)], ["ann", message("Mia", MIA)]]));
  });

  it("says nothing about them when none were due", async () => {
    const { server, db, calls } = await setUp();
    db.answer(CLAIM, { data: [] });
    expect(await server.sendScheduledNotifications(TUESDAY)).toEqual({});
    expect(calls(CLAIM)).toHaveLength(1);
  });

  it("leaves out someone who's switched them off, asking about that switch only", async () => {
    const { server, db, sent } = await setUp();
    db.answer(CLAIM, { data: [choice(SAM, "Sam")] });
    db.answer("table:notification_settings", { data: [{ user_id: ANN }] });
    expect(await server.sendScheduledNotifications(TUESDAY)).toEqual({ goldenRecords: 0 });
    expect(sent()).toEqual([]);
    const asked = db.callsFor("table:notification_settings").filter((call) => call.method === "eq");
    expect(asked.map((call) => call.args)).toEqual([["golden_record", false]]);
  });
});

describe("when something goes wrong", () => {
  it("still sends the reveal when golden records can't be checked", async () => {
    const working = await setUp();
    working.db.answer(CLAIM, { data: [choice(SAM, "Sam")] });
    expect(await working.server.sendScheduledNotifications(REVEAL)).toEqual({ reveal: 2, goldenRecords: 1 });

    const failing = await setUp();
    failing.db.answer(CLAIM, { error: DOWN });
    const result = await failing.server.sendScheduledNotifications(REVEAL).catch(() => null);
    if (result) expect(result).toMatchObject({ reveal: 2 });
    expect(failing.sent().map(([label]) => label).sort()).toEqual(["ann", "ben"]);
  });

  it.each([
    ["last call", REVEAL - 24 * HOUR + 5 * MINUTE, "lastCall", "last-call"],
    ["Sunday reminder", REVEAL - 3 * HOUR + 5 * MINUTE, "reminder", "reminder"],
  ])("still sends the %s when golden records can't be checked", async (_, at, name, tag) => {
    const nobodyPicked = async () => {
      const app = await setUp();
      app.db.answer("table:picks", { data: [] });
      app.db.answer("rpc:reminder_friends", { data: [] });
      return app;
    };
    const working = await nobodyPicked();
    working.db.answer(CLAIM, { data: [choice(SAM, "Sam")] });
    expect(await working.server.sendScheduledNotifications(at)).toEqual({ [name]: 2, goldenRecords: 1 });

    const failing = await nobodyPicked();
    failing.db.answer(CLAIM, { error: DOWN });
    await failing.server.sendScheduledNotifications(at).catch(() => null);
    expect(failing.sent().map(([label, { tag: sent }]) => [label, sent]).sort()).toEqual([["ann", tag], ["ben", tag]]);
  });

  it("still sends the Midweek Mix's when golden records can't be checked", async () => {
    const prompt = { id: BENS_PICK, prompt: "A rainy day", opens_at: "2027-01-04T14:00:00+00:00", closes_at: "2027-01-08T13:59:59+00:00" };
    const working = await setUp();
    working.db.answer("table:mix_prompts", { data: prompt });
    working.db.answer(CLAIM, { data: [choice(SAM, "Sam")] });
    expect(await working.server.sendScheduledNotifications(TUESDAY)).toEqual({ mixOpen: 2, goldenRecords: 1 });

    const failing = await setUp();
    failing.db.answer("table:mix_prompts", { data: prompt });
    failing.db.answer(CLAIM, { error: DOWN });
    await failing.server.sendScheduledNotifications(TUESDAY).catch(() => null);
    expect(failing.sent().map(([, { tag }]) => tag)).toEqual(["mix-open", "mix-open"]);
  });

  it("gives them back for the next check when sending can't start", async () => {
    const { server, db, calls, sent, breakDevices } = await setUp();
    db.answer(CLAIM, { data: [choice(SAM, "Sam"), choice(MIA, "Mia", BEN, BENS_PICK)] });
    breakDevices();
    await server.sendScheduledNotifications(TUESDAY).catch(() => null);
    expect(sent()).toEqual([]);
    const released = calls(RELEASE).flatMap(({ p_pick_ids, p_giver_ids }) =>
      (p_pick_ids as string[]).map((pick, index) => `${pick} ${(p_giver_ids as string[])[index]}`),
    );
    expect(released.sort()).toEqual([`${BENS_PICK} ${MIA}`, `${PICK} ${SAM}`]);
  });

  it("doesn't give back one that was sent but didn't arrive, so nobody's told twice", async () => {
    const { server, db, calls } = await setUp({ ann: 500 });
    db.answer(CLAIM, { data: [choice(SAM, "Sam")] });
    expect(await server.sendScheduledNotifications(TUESDAY)).toEqual({ goldenRecords: 0 });
    expect(calls(RELEASE)).toEqual([]);
  });
});
