// loadGoldenRecords (src/features/admin/data/golden-records.ts): how many
// people gave a golden record each week, out of those who could, and how many
// were given each day, from the database's admin_* functions. The counting
// itself is the database's (scripts/tests/database/rules.mjs).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadGoldenRecords, type ActivityRange } from "@/features/admin/data";
import { database } from "./database";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const WEEKS = "admin_golden_record_weeks";
const DAILY = "admin_daily_golden_records";
const MONTHS = "admin_golden_record_months";
const WEEK = 7 * 86_400_000;
const FIRST = Date.parse("2027-01-03T03:00:00Z");
const revealOn = (day: string) => Date.parse(`${day}T03:00:00Z`);
// Wednesday 12 May 2027, midday in Brisbane. The latest reveal was Sunday 9 May.
const NOW = Date.parse("2027-05-12T02:00:00Z");
const LATEST = revealOn("2027-05-09");

// One row per reveal asked for, whatever order the database gives them in:
// 20 people could give one, and 1 to 19 did. Refuses what the real one does.
let nobodyCould: number[];
const weekRows = ({ p_latest, p_weeks }: Record<string, unknown>) => {
  const latest = Date.parse(String(p_latest));
  if (!(Number(p_weeks) >= 1 && Number(p_weeks) <= 26) || latest > Date.now()) throw new Error("The database would refuse (22023).");
  return Array.from({ length: Number(p_weeks) }, (_, index) => {
    const revealAt = latest - index * WEEK;
    const empty = nobodyCould.includes(revealAt);
    return { reveal_at: new Date(revealAt).toISOString(), eligible: empty ? 0 : 20, gave: empty ? 0 : gaveAt(revealAt) };
  });
};
const gaveAt = (revealAt: number) => Math.abs(Math.round((revealAt - FIRST) / WEEK) % 19) + 1;
const week = (revealAt: number) => ({ revealAt, count: gaveAt(revealAt), outOf: 20 });
const weeksBetween = (from: number, to: number) => Array.from({ length: (to - from) / WEEK + 1 }, (_, index) => week(from + index * WEEK));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  nobodyCould = [];
  database.reset();
  database.answer(WEEKS, weekRows);
  database.answer(DAILY, [
    { day: "2027-05-11", golden_records: 4 },
    { day: "2027-05-12", golden_records: 7 },
  ]);
  database.answer(MONTHS, [{ this_month: 31, last_month: 58 }]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the weeks", () => {
  it.each([
    ["30", "2027-04-18"],
    ["90", "2027-02-14"],
    ["all", "2027-01-03"],
  ] as [ActivityRange, string][])("are the revealed ones in the period, oldest first (%s)", async (range, from) => {
    expect((await loadGoldenRecords(range)).weeks).toEqual(weeksBetween(revealOn(from), LATEST));
    for (const args of database.argsFor(WEEKS)) expect(Date.parse(String(args.p_latest))).toBe(LATEST);
  });

  it("are 26 at most", async () => {
    vi.setSystemTime(NOW + 20 * WEEK);
    expect((await loadGoldenRecords("all")).weeks).toEqual(weeksBetween(LATEST - 5 * WEEK, LATEST + 20 * WEEK));
  });

  it("start with the 3 January reveal, as soon as it happens", async () => {
    vi.setSystemTime(FIRST);
    for (const range of ["30", "90", "all"] as const) expect((await loadGoldenRecords(range)).weeks).toEqual([week(FIRST)]);
  });

  // Not an error either, which the Overview would say in the figures' place.
  it.each(["30", "90", "all"] as ActivityRange[])("are none before the 3 January reveal, not even the 27 December one (%s)", async (range) => {
    vi.setSystemTime(FIRST - 1000);
    const { weeks, thisMonth, lastMonth } = await loadGoldenRecords(range);
    expect({ weeks, thisMonth, lastMonth }).toEqual({ weeks: [], thisMonth: 31, lastMonth: 58 });
  });

  it("leave out weeks nobody could give one in", async () => {
    nobodyCould = [revealOn("2027-05-02")];
    const { weeks } = await loadGoldenRecords("30");
    expect(weeks.map(({ revealAt }) => revealAt)).toEqual(["2027-04-18", "2027-04-25", "2027-05-09"].map(revealOn));
  });
});

describe("the days and months", () => {
  it.each([
    ["30", "2027-04-13"],
    ["90", "2027-02-12"],
  ] as [ActivityRange, string][])("covers the period's Brisbane days, today included (%s)", async (range, from) => {
    expect((await loadGoldenRecords(range)).daily).toEqual([
      { day: "2027-05-11", goldenRecords: 4 },
      { day: "2027-05-12", goldenRecords: 7 },
    ]);
    expect(database.argsFor(DAILY)).toEqual([{ p_from: from, p_to: "2027-05-12" }]);
  });

  it("gives this month's and last month's totals, by Brisbane's day", async () => {
    vi.setSystemTime(Date.parse("2027-05-31T14:00:00Z")); // 1 June in Brisbane
    expect(await loadGoldenRecords("30")).toMatchObject({ thisMonth: 31, lastMonth: 58 });
    expect(database.argsFor(MONTHS)).toEqual([{ p_today: "2027-06-01" }]);
  });
});

it.each([WEEKS, DAILY, MONTHS])("throws when %s fails, so the page can say so", async (name) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  database.fail(name, { code: "57014", message: "Too slow" });
  const outcome = await loadGoldenRecords("30").then(
    () => "loaded",
    () => "threw",
  );
  expect(outcome).toBe("threw");
});

it("asks with the admin's own login, never the secret key", async () => {
  await loadGoldenRecords("30");
  expect(database.argsFor(DAILY)).toHaveLength(1);
  expect(database.secretKeyUses).toBe(0);
});
