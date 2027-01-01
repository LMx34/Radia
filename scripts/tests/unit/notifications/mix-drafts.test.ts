// Draft Midweek Mix prompts and the notifications (/feature mix-schedule): a
// draft is never announced, opening or closing, and never hides the confirmed
// prompt before it. Once confirmed late, its opening notification goes at the
// next check that allows it, never overnight.
//
// mix_prompts is a small table kept here that really filters, sorts and
// limits, so these don't depend on how the code asks for the current prompt.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { device, fakePushServices, loadNotifications, keysRow } from "./helpers";
import { readableDevice, sentTo } from "./read-push";

type Row = Record<string, unknown>;
const table = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));

vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  // Times are compared as moments, everything else as it is.
  const plain = (value: unknown) => (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) ? Date.parse(value) : value) as number;
  const compare: Record<string, (one: unknown, other: unknown) => boolean> = {
    eq: (one, other) => plain(one) === plain(other),
    is: (one, other) => plain(one) === plain(other),
    neq: (one, other) => plain(one) !== plain(other),
    lt: (one, other) => plain(one) < plain(other),
    lte: (one, other) => plain(one) <= plain(other),
    gt: (one, other) => plain(one) > plain(other),
    gte: (one, other) => plain(one) >= plain(other),
  };
  const asWritten = (value: unknown) => (value === "true" ? true : value === "false" ? false : value);

  function prompts() {
    let rows = [...table.rows];
    let columns = "*";
    let single = false;
    const query: Record<string, unknown> = {
      select(names = "*") {
        columns = names;
        return query;
      },
      match(values: Row) {
        rows = rows.filter((row) => Object.entries(values).every(([name, value]) => compare.eq(row[name], value)));
        return query;
      },
      filter(name: string, operator: string, value: unknown) {
        rows = rows.filter((row) => compare[operator](row[name], asWritten(value)));
        return query;
      },
      not(name: string, operator: string, value: unknown) {
        rows = rows.filter((row) => !compare[operator](row[name], asWritten(value)));
        return query;
      },
      order(name: string, { ascending = true } = {}) {
        rows.sort((one, other) => (plain(one[name]) - plain(other[name])) * (ascending ? 1 : -1));
        return query;
      },
      limit(count: number) {
        rows = rows.slice(0, count);
        return query;
      },
      maybeSingle() {
        single = true;
        return query;
      },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        const names = columns.split(",").map((name) => name.trim());
        const found = rows.map((row) => (columns === "*" ? row : Object.fromEntries(names.map((name) => [name, row[name]]))));
        return Promise.resolve({ data: single ? (found[0] ?? null) : found, error: null }).then(resolve, reject);
      },
    };
    for (const [operator, passes] of Object.entries(compare)) {
      query[operator] = (name: string, value: unknown) => {
        rows = rows.filter((row) => passes(row[name], value));
        return query;
      };
    }
    return query;
  }

  return {
    createAdminClient: () => {
      const { client } = fake();
      return { ...client, from: (name: string) => (name === "mix_prompts" ? prompts() : client.from(name)) };
    },
  };
});

const ANN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const at = (time: string) => Date.parse(`${time}+10:00`); // Brisbane

// Last week's prompt, confirmed and closed, and this week's (Tuesday 8 to
// Friday 11 December 2026), still a draft.
const LAST_WEEK = { id: "1", opens_on: "2026-12-01", prompt: "Your first concert", opens_at: "2026-11-30T14:00:00+00:00", closes_at: "2026-12-04T13:59:59+00:00", confirmed: true };
const DRAFT = { id: "2", opens_on: "2026-12-08", prompt: "A song for a rainy day", opens_at: "2026-12-07T14:00:00+00:00", closes_at: "2026-12-11T13:59:59+00:00", confirmed: false };

const WEDNESDAY_10AM = at("2026-12-09T10:00:00");
const SATURDAY_MIDNIGHT = at("2026-12-12T00:00:00");

async function ready() {
  const loaded = await loadNotifications();
  loaded.fake.answer("rpc:notification_keys", { data: [keysRow] });
  loaded.fake.answer("table:notification_settings", { data: [] });
  loaded.fake.answer("table:sent_notifications", { data: null, error: null });
  loaded.fake.answer("table:push_subscriptions", { data: [device("ann", ANN)] });
  return loaded;
}

beforeEach(() => {
  table.rows = [{ ...LAST_WEEK }, { ...DRAFT }];
});

describe("a Midweek Mix prompt that's still a draft", () => {
  it("isn't announced while it would have been open", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({});
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.wasCalled("table:sent_notifications")).toBe(false);
  });

  it("isn't announced as closed when its week closes", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({});
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(fake.wasCalled("table:sent_notifications")).toBe(false);
  });

  it("doesn't hide the confirmed prompt before it, which is still announced", async () => {
    // One with times of its own, still open on the Wednesday.
    table.rows = [{ ...LAST_WEEK, closes_at: "2026-12-10T13:59:59+00:00" }, { ...DRAFT }];
    const { server, fake } = await ready();
    const push = fakePushServices();
    const phone = readableDevice("ann", ANN);
    fake.answer("table:push_subscriptions", { data: [phone.row] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({ mixOpen: 1 });
    expect(sentTo(push.fetchMock, phone)).toMatchObject({ body: expect.stringContaining(LAST_WEEK.prompt) });
  });
});

describe("a Midweek Mix prompt confirmed late", () => {
  it("is announced at the next check, and as closed when it closes", async () => {
    const { server, fake } = await ready();
    const push = fakePushServices();
    const phone = readableDevice("ann", ANN);
    fake.answer("table:push_subscriptions", { data: [phone.row] });
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM)).toEqual({});
    table.rows[1].confirmed = true;
    expect(await server.sendScheduledNotifications(WEDNESDAY_10AM + 15 * 60_000)).toEqual({ mixOpen: 1 });
    expect(sentTo(push.fetchMock, phone)).toMatchObject({ body: expect.stringContaining(DRAFT.prompt) });
    expect(await server.sendScheduledNotifications(SATURDAY_MIDNIGHT)).toEqual({ mixClosed: 1 });
  });

  it("isn't announced overnight: one confirmed at 3am waits until 8am", async () => {
    table.rows[1].confirmed = true;
    const { server } = await ready();
    const push = fakePushServices();
    expect(await server.sendScheduledNotifications(at("2026-12-10T03:00:00"))).toEqual({});
    expect(push.fetchMock).not.toHaveBeenCalled();
    expect(await server.sendScheduledNotifications(at("2026-12-10T08:00:00"))).toEqual({ mixOpen: 1 });
  });
});
