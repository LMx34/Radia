// "GIF comments" in the admin centre's Overview (loadOverview in
// src/features/admin/data.ts): GIF comments and replies (Feed and Midweek Mix
// together) per Brisbane day over the chosen 30 days / 90 days / All
// (admin_gif_comment_counts), how many in the last 7 days (today included),
// and the all-time total (admin_gif_comment_total). Counts only.
//
// The pretend admin_gif_comment_counts answers from one set of days, for
// whatever dates it's asked (p_from null meaning from the first), so the test
// doesn't fix how many times it's asked or for which periods.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverview } from "@/features/admin/data";
import { fake } from "../support/fake-supabase";

// The secret-key client must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

// 2:30pm on 31 December UTC is 12:30am on 1 January 2027 in Brisbane, so
// "today" is already the 1st there.
const JUST_AFTER_MIDNIGHT = new Date("2026-12-31T14:30:00.000Z");

const COUNTS = "admin_gif_comment_counts";
const TOTAL = "admin_gif_comment_total";
const argsOf = (name: string) => fake().callsFor(`rpc:${name}`).map((call) => call.args[0]);

// Every Brisbane day from `first` to `last`, with its count (0 unless given).
function days(first: string, last: string, counts: Record<string, number>) {
  const rows: { day: string; gif_comments: number }[] = [];
  for (let at = Date.parse(`${first}T00:00:00Z`); at <= Date.parse(`${last}T00:00:00Z`); at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    rows.push({ day, gif_comments: counts[day] ?? 0 });
  }
  return rows;
}

// admin_gif_comment_counts gives the rows between p_from (or the first) and
// p_to; admin_gif_comment_total gives `total`.
function answerGifCounts(stored: { day: string; gif_comments: number }[], total: number) {
  fake().answer(`rpc:${TOTAL}`, { data: [{ gif_comments: total }] });
  const client = fake().client as unknown as { rpc: (name: string, args?: unknown) => Record<string, unknown> };
  const rpc = client.rpc.bind(client);
  client.rpc = (name: string, args?: unknown) => {
    const query = rpc(name, args);
    if (name !== COUNTS) return query;
    const { p_from: from, p_to: to } = (args ?? {}) as { p_from: string | null; p_to: string };
    const rows = stored.filter((row) => (from === null || row.day >= from) && row.day <= to);
    query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null, count: null }).then(resolve, reject);
    return query;
  };
}

// GIF comments from 20 November 2026 to today (1 January 2027): some in the
// last 7 days (26 December to 1 January), some just before them, and some
// before the 30-day chart begins (3 December).
const STORED = days("2026-11-20", "2027-01-01", {
  "2026-11-20": 4, // the first GIF comment's day
  "2026-12-02": 6, // the day before the 30-day chart begins
  "2026-12-03": 1, // the 30-day chart's first day
  "2026-12-25": 9, // the day before the last 7 days
  "2026-12-26": 2, // the first of the last 7 days
  "2026-12-29": 3,
  "2027-01-01": 5, // today
});
const daily = (from: string) =>
  STORED.filter((row) => row.day >= from).map((row) => ({ day: row.day, gifComments: row.gif_comments }));

describe("loadOverview's GIF comments", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUST_AFTER_MIDNIGHT);
    secretKey.used = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives GIF comments per day over the 30-day chart, the last 7 days' count and the all-time total", async () => {
    answerGifCounts(STORED, 312);
    const overview = await loadOverview("30");
    expect(overview.gifComments).toEqual({ daily: daily("2026-12-03"), lastWeek: 10, total: 312 });
  });

  it("gives the 90-day chart from 4 October, with the same last 7 days and total", async () => {
    answerGifCounts(days("2026-10-04", "2027-01-01", Object.fromEntries(STORED.map((row) => [row.day, row.gif_comments]))), 312);
    const overview = await loadOverview("90");
    expect(overview.gifComments.daily).toHaveLength(90);
    expect(overview.gifComments.daily[0]).toEqual({ day: "2026-10-04", gifComments: 0 });
    expect(overview.gifComments.daily.at(-1)).toEqual({ day: "2027-01-01", gifComments: 5 });
    expect(overview.gifComments.lastWeek).toBe(10);
    expect(overview.gifComments.total).toBe(312);
  });

  it("gives every day from the first GIF comment for All", async () => {
    answerGifCounts(STORED, 312);
    const overview = await loadOverview("all");
    expect(overview.gifComments).toEqual({ daily: daily("2026-11-20"), lastWeek: 10, total: 312 });
  });

  it("asks for the chart's days with the same dates as the other daily charts", async () => {
    answerGifCounts(STORED, 0);
    await loadOverview("30");
    expect(argsOf(COUNTS)).toContainEqual({ p_from: "2026-12-03", p_to: "2027-01-01" });
    await loadOverview("all");
    expect(argsOf(COUNTS)).toContainEqual({ p_from: null, p_to: "2027-01-01" });
  });

  it("gives zeros when there are no GIF comments yet", async () => {
    answerGifCounts(days("2026-12-30", "2027-01-01", {}), 0);
    const overview = await loadOverview("30");
    expect(overview.gifComments).toEqual({
      daily: [
        { day: "2026-12-30", gifComments: 0 },
        { day: "2026-12-31", gifComments: 0 },
        { day: "2027-01-01", gifComments: 0 },
      ],
      lastWeek: 0,
      total: 0,
    });
    expect(argsOf(TOTAL).length).toBeGreaterThan(0);
  });

  it("asks with the admin's own login, never the secret key", async () => {
    answerGifCounts(STORED, 312);
    const overview = await loadOverview("30");
    expect(overview.gifComments.total).toBe(312);
    expect(secretKey.used).toBe(0);
  });
});
