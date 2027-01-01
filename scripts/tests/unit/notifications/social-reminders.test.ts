// The two weekly pick reminders (/feature social-reminders): each says you
// haven't picked yet, how many of your friends have, and names up to three
// of them, closest first. MESSAGES.lastCall, MESSAGES.reminder and
// sendScheduledNotifications in src/features/notifications/server.ts. Who is
// closest is worked out by the database (reminder_friends), so it's tested in
// scripts/tests/database/rules.mjs.
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/features/notifications/server";
import { fakePushServices, keysRow, loadNotifications } from "./helpers";
import { readableDevice, sentTo } from "./read-push";

// The friends are looked up with the secret key, so a client acting for the
// person signed in is never the one to use.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("The reminders must use the secret key");
  },
}));

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CAT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REVEAL = Date.parse("2026-12-06T03:00:00Z"); // Sunday 6 December, 1pm Brisbane
const SATURDAY = REVEAL - 24 * HOUR + 5 * MINUTE;
const SUNDAY = REVEAL - 3 * HOUR + 5 * MINUTE;

const lastCall = (body: string) => ({ title: "Radia", body, url: "/pick", tag: "last-call" });
const reminder = (body: string) => ({ title: "Radia", body, url: "/pick", tag: "reminder" });

// The wording from before, still used without friends to talk about.
const PLAIN_LAST_CALL = lastCall("There are less than 24 hours left until the final reveal. Get your picks in now.");
const PLAIN_REMINDER = reminder("Don’t forget to submit your song of the week before 1pm today :)");

describe("the last call's text", () => {
  it.each([
    [
      "one friend has picked",
      { count: 1, names: ["Sam"] },
      "You haven’t picked your song of the week yet, but your friend Sam has. Less than 24 hours left!",
    ],
    [
      "two friends have picked",
      { count: 2, names: ["Sam", "Mia"] },
      "You haven’t picked your song of the week yet, but 2 of your friends have: Sam and Mia. Less than 24 hours left!",
    ],
    [
      "three friends have picked",
      { count: 3, names: ["Sam", "Mia", "Jo"] },
      "You haven’t picked your song of the week yet, but 3 of your friends have: Sam, Mia and Jo. Less than 24 hours left!",
    ],
    [
      "four friends have picked",
      { count: 4, names: ["Sam", "Mia", "Jo"] },
      "You haven’t picked your song of the week yet, but 4 of your friends have, including Sam, Mia and Jo. Less than 24 hours left!",
    ],
    [
      "seven friends have picked",
      { count: 7, names: ["Sam", "Mia", "Jo"] },
      "You haven’t picked your song of the week yet, but 7 of your friends have, including Sam, Mia and Jo. Less than 24 hours left!",
    ],
    [
      "none of their friends has picked",
      { count: 0, names: [] },
      "You haven’t picked your song of the week yet, and neither have your friends. Be the first to lock in! Less than 24 hours left.",
    ],
  ])("when %s", (_, friends, body) => {
    expect(MESSAGES.lastCall(friends)).toEqual(lastCall(body));
  });
});

describe("the Sunday reminder's text", () => {
  it.each([
    [
      "one friend has picked",
      { count: 1, names: ["Sam"] },
      "You still haven’t picked your song of the week, but your friend Sam has. Get yours in before 1pm!",
    ],
    [
      "two friends have picked",
      { count: 2, names: ["Sam", "Mia"] },
      "You still haven’t picked your song of the week, but 2 of your friends have: Sam and Mia. Get yours in before 1pm!",
    ],
    [
      "three friends have picked",
      { count: 3, names: ["Sam", "Mia", "Jo"] },
      "You still haven’t picked your song of the week, but 3 of your friends have: Sam, Mia and Jo. Get yours in before 1pm!",
    ],
    [
      "four friends have picked",
      { count: 4, names: ["Sam", "Mia", "Jo"] },
      "You still haven’t picked your song of the week, but 4 of your friends have, including Sam, Mia and Jo. Get yours in before 1pm!",
    ],
    [
      "seven friends have picked",
      { count: 7, names: ["Sam", "Mia", "Jo"] },
      "You still haven’t picked your song of the week, but 7 of your friends have, including Sam, Mia and Jo. Get yours in before 1pm!",
    ],
    [
      "none of their friends has picked",
      { count: 0, names: [] },
      "You still haven’t picked your song of the week, and neither have your friends. Be the first to lock in before 1pm!",
    ],
  ])("when %s", (_, friends, body) => {
    expect(MESSAGES.reminder(REVEAL, friends)).toEqual(reminder(body));
  });

  it("takes its time from the reveal, whether or not a friend has picked", () => {
    const halfAnHourLater = REVEAL + 30 * MINUTE;
    expect(MESSAGES.reminder(halfAnHourLater, { count: 1, names: ["Sam"] }).body).toBe(
      "You still haven’t picked your song of the week, but your friend Sam has. Get yours in before 1:30pm!",
    );
    expect(MESSAGES.reminder(halfAnHourLater, { count: 0, names: [] }).body).toBe(
      "You still haven’t picked your song of the week, and neither have your friends. Be the first to lock in before 1:30pm!",
    );
  });
});

describe("the names in the reminders", () => {
  it("are shown whole, up to the longest a name can be (30 characters)", () => {
    const longest = ["Maximiliana Featherstonehaugh", "Bartholomew Cholmondeley-Smith", "Persephone Wriothesley-Marchba"];
    expect(longest.map((name) => name.length)).toEqual([29, 30, 30]);
    expect(MESSAGES.lastCall({ count: 5, names: longest }).body).toBe(
      "You haven’t picked your song of the week yet, but 5 of your friends have, including Maximiliana Featherstonehaugh, Bartholomew Cholmondeley-Smith and Persephone Wriothesley-Marchba. Less than 24 hours left!",
    );
    expect(MESSAGES.reminder(REVEAL, { count: 3, names: longest }).body).toBe(
      "You still haven’t picked your song of the week, but 3 of your friends have: Maximiliana Featherstonehaugh, Bartholomew Cholmondeley-Smith and Persephone Wriothesley-Marchba. Get yours in before 1pm!",
    );
  });

  it("are on one line: runs of spaces and line breaks become one space", () => {
    const names = ["Sam   Lee", "Mia\nRose", "Jo \r\n\t Ann"];
    expect(MESSAGES.lastCall({ count: 3, names }).body).toBe(
      "You haven’t picked your song of the week yet, but 3 of your friends have: Sam Lee, Mia Rose and Jo Ann. Less than 24 hours left!",
    );
    expect(MESSAGES.reminder(REVEAL, { count: 1, names: ["Sam \n Lee"] }).body).toBe(
      "You still haven’t picked your song of the week, but your friend Sam Lee has. Get yours in before 1pm!",
    );
  });
});

type Row = { user_id: string; friends_picked: number; names: string[] };
type Reminded = {
  devices: ReturnType<typeof readableDevice>[];
  picked?: string[];
  switchedOff?: string[];
  friends: Row[] | "refused" | "unreachable";
};

// The notification code with these devices, picks, switches and answers from
// reminder_friends. Devices and friends are given only for the people a query
// asks about (as the database would), however many queries the code makes.
async function setUp({ devices, picked = [], switchedOff = [], friends }: Reminded) {
  const { server, fake } = await loadNotifications();
  const push = fakePushServices();
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  fake.answer("rpc:notification_keys", { data: [keysRow] });
  fake.answer("table:sent_notifications", { data: null, error: null });
  fake.answer("table:notification_settings", { data: switchedOff.map((user_id) => ({ user_id })) });
  fake.answer("table:picks", { data: picked.map((user_id) => ({ user_id })) });

  let deviceQueries = 0;
  fake.answer("table:push_subscriptions", {
    get data() {
      const calls = fake.callsFor("table:push_subscriptions");
      const starts = calls.flatMap((call, index) => (call.method === "from" ? [index] : []));
      const query = calls.slice(starts[deviceQueries], starts[deviceQueries + 1]);
      deviceQueries += 1;
      const only = query.find((call) => call.method === "in" || call.method === "eq")?.args[1];
      return devices.map((device) => device.row).filter((row) => only === undefined || [only].flat().includes(row.user_id));
    },
  });

  const lookups = () =>
    fake
      .callsFor("rpc:reminder_friends")
      .filter((call) => call.method === "rpc")
      .map((call) => call.args[0] as { p_reveal_at: string; p_people: string[] });
  let lookupsAnswered = 0;
  if (friends === "refused") {
    fake.answer("rpc:reminder_friends", { error: { code: "XX000", message: "database down" } });
  } else {
    fake.answer("rpc:reminder_friends", {
      get data() {
        if (friends === "unreachable") throw new TypeError("fetch failed");
        const { p_people: people } = lookups()[lookupsAnswered];
        lookupsAnswered += 1;
        return friends.filter((row) => people.includes(row.user_id));
      },
    });
  }

  const records = (method: string) => fake.callsFor("table:sent_notifications").filter((call) => call.method === method);
  const textOf = (device: ReturnType<typeof readableDevice>) => sentTo(push.fetchMock, device);
  return { server, push, logged, lookups, records, textOf };
}

const annsFriends: Row = { user_id: ANN, friends_picked: 7, names: ["Sam", "Mia", "Jo"] };
const bensFriends: Row = { user_id: BEN, friends_picked: 1, names: ["Ann"] };

describe.each([
  {
    which: "the last call",
    now: SATURDAY,
    key: "lastCall",
    kind: "last_call",
    plain: PLAIN_LAST_CALL,
    anns: lastCall(
      "You haven’t picked your song of the week yet, but 7 of your friends have, including Sam, Mia and Jo. Less than 24 hours left!",
    ),
    bens: lastCall("You haven’t picked your song of the week yet, but your friend Ann has. Less than 24 hours left!"),
    noneYet: lastCall(
      "You haven’t picked your song of the week yet, and neither have your friends. Be the first to lock in! Less than 24 hours left.",
    ),
  },
  {
    which: "the Sunday reminder",
    now: SUNDAY,
    key: "reminder",
    kind: "reminder",
    plain: PLAIN_REMINDER,
    anns: reminder(
      "You still haven’t picked your song of the week, but 7 of your friends have, including Sam, Mia and Jo. Get yours in before 1pm!",
    ),
    bens: reminder("You still haven’t picked your song of the week, but your friend Ann has. Get yours in before 1pm!"),
    noneYet: reminder(
      "You still haven’t picked your song of the week, and neither have your friends. Be the first to lock in before 1pm!",
    ),
  },
])("sending $which", ({ now, key, kind, plain, anns, bens, noneYet }) => {
  it("tells each person about their own friends, at the same check", async () => {
    const [ann, ben, cat] = [readableDevice("ann", ANN), readableDevice("ben", BEN), readableDevice("cat", CAT)];
    const { server, textOf } = await setUp({
      devices: [ann, ben, cat],
      friends: [annsFriends, bensFriends, { user_id: CAT, friends_picked: 0, names: [] }],
    });
    expect(await server.sendScheduledNotifications(now)).toEqual({ [key]: 3 });
    expect(textOf(ann)).toEqual(anns);
    expect(textOf(ben)).toEqual(bens);
    expect(textOf(cat)).toEqual(noneYet);
  });

  it("keeps the wording from before for someone with no friends", async () => {
    const [ann, ben] = [readableDevice("ann", ANN), readableDevice("ben", BEN)];
    const { server, textOf } = await setUp({ devices: [ann, ben], friends: [annsFriends] });
    expect(await server.sendScheduledNotifications(now)).toEqual({ [key]: 2 });
    expect(textOf(ann)).toEqual(anns);
    expect(textOf(ben)).toEqual(plain);
  });

  it("gives all of a person's devices the same text, once each, and counts the devices reached", async () => {
    const [phone, laptop, ben] = [readableDevice("phone", ANN), readableDevice("laptop", ANN), readableDevice("ben", BEN)];
    const { server, push, textOf } = await setUp({ devices: [phone, laptop, ben], friends: [annsFriends, bensFriends] });
    expect(await server.sendScheduledNotifications(now)).toEqual({ [key]: 3 });
    expect(push.reached().sort()).toEqual(["ben", "laptop", "phone"]);
    expect(textOf(phone)).toEqual(anns);
    expect(textOf(laptop)).toEqual(anns);
    expect(textOf(ben)).toEqual(bens);
  });

  it("looks the friends up for the coming reveal", async () => {
    const { server, lookups } = await setUp({ devices: [readableDevice("ann", ANN)], friends: [annsFriends] });
    await server.sendScheduledNotifications(now);
    expect(lookups().map((args) => Date.parse(args.p_reveal_at))).toEqual([REVEAL]);
    expect(lookups()[0].p_people).toContain(ANN);
  });

  it("still goes only to people who haven't picked and have the pick reminders on", async () => {
    const [ann, ben, cat] = [readableDevice("ann", ANN), readableDevice("ben", BEN), readableDevice("cat", CAT)];
    const { server, push, textOf } = await setUp({
      devices: [ann, ben, cat],
      picked: [BEN],
      switchedOff: [CAT],
      friends: [annsFriends, bensFriends, { user_id: CAT, friends_picked: 2, names: ["Sam", "Ann"] }],
    });
    expect(await server.sendScheduledNotifications(now)).toEqual({ [key]: 1 });
    expect(push.reached()).toEqual(["ann"]);
    expect(textOf(ann)).toEqual(anns);
  });

  it("is still recorded once for the reveal, and expires when the reveal happens, for everyone", async () => {
    const [ann, ben] = [readableDevice("ann", ANN), readableDevice("ben", BEN)];
    const { server, push, records, textOf } = await setUp({ devices: [ann, ben], friends: [annsFriends, bensFriends] });
    await server.sendScheduledNotifications(now);
    expect([textOf(ann), textOf(ben)]).toEqual([anns, bens]);
    expect(records("insert").map((call) => call.args)).toEqual([[{ kind, reveal_at: new Date(REVEAL).toISOString() }]]);
    expect(records("delete")).toEqual([]);
    const untilTheReveal = String((REVEAL - now) / 1000);
    expect([push.headersFor("ann").TTL, push.headersFor("ben").TTL]).toEqual([untilTheReveal, untilTheReveal]);
  });

  it.each(["refused", "unreachable"] as const)(
    "goes out once with the wording from before if the friends can't be looked up (%s), and logs the problem",
    async (friends) => {
      const [ann, ben] = [readableDevice("ann", ANN), readableDevice("ben", BEN)];
      const { server, push, logged, lookups, records, textOf } = await setUp({ devices: [ann, ben], friends });
      expect(await server.sendScheduledNotifications(now)).toEqual({ [key]: 2 });
      expect(lookups()).toHaveLength(1); // not tried again
      expect(logged).toHaveBeenCalled();
      expect(push.reached().sort()).toEqual(["ann", "ben"]);
      expect([textOf(ann), textOf(ben)]).toEqual([plain, plain]);
      expect(records("insert")).toHaveLength(1);
      expect(records("delete")).toEqual([]); // so the next check doesn't send it again
    },
  );
});

describe("the reveal's notification", () => {
  it("is the same for everyone, and looks no friends up (only the reminders do)", async () => {
    const [ann, ben] = [readableDevice("ann", ANN), readableDevice("ben", BEN)];
    const { server, push, lookups } = await setUp({ devices: [ann, ben], friends: [annsFriends, bensFriends] });
    await server.sendScheduledNotifications(SUNDAY);
    expect(lookups()).toHaveLength(1);

    push.fetchMock.mockClear();
    expect(await server.sendScheduledNotifications(REVEAL + 5 * MINUTE)).toEqual({ reveal: 2 });
    expect(lookups()).toHaveLength(1);
    const text = {
      title: "Radia",
      body: "They’re out! Come and see what songs your friends have been loving this week",
      url: "/feed?reveal=1",
      tag: "reveal",
    };
    expect([ann, ben].map((device) => sentTo(push.fetchMock, device))).toEqual([text, text]);
  });
});
