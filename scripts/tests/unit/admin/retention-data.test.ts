// loadRetention (src/features/admin/data.ts): the figures behind the
// Overview's three retention charts and its cohort table, from the database's
// admin_retention_weeks and admin_cohorts. The charts follow the slicer (the
// revealed weeks in the last 30 or 90 Brisbane days, or the last 26); the
// cohorts are always the latest 26 join weeks.
//
// The database is a stand-in that answers as the spec says the functions do:
// one row per reveal for the p_weeks reveals ending at p_latest, refusing
// anything but 1 to 26 weeks or a reveal still to come.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRetention, type ActivityRange } from "@/features/admin/data";
import { fake } from "../support/fake-supabase";

const WEEK = 7 * 24 * 60 * 60 * 1000;
// Thursday 24 December 2026, 3pm in Brisbane: the last reveal was Sunday
// 20 December (03:00 UTC).
const THURSDAY = "2026-12-24T05:00:00.000Z";
const TRACKED_SINCE = "2026-12-01T02:00:00+00:00";
const reveal = (day: string) => Date.parse(`${day}T03:00:00.000Z`);
const days = (weeks: { revealAt: number }[]) => weeks.map((week) => new Date(week.revealAt).toISOString().slice(0, 10));

type Args = { p_latest: string; p_weeks: number };
type WeekRow = {
  picked: number;
  previous_picked: number;
  picked_again: number;
  new_accounts: number;
  new_picked: number;
  opened: number | null;
  tracked_since: string | null;
};
type CohortDbRow = { first_reveal_at: string; week: number; accounts: number; picked: number };

const BUSY: WeekRow = { picked: 8, previous_picked: 6, picked_again: 5, new_accounts: 4, new_picked: 3, opened: 7, tracked_since: TRACKED_SINCE };

let asked: { name: string; args: Args }[];
let weekRows: Record<string, Partial<WeekRow>>; // changes to BUSY, by the reveal's date
let cohortRows: (args: Args) => CohortDbRow[];
let failing: string | null;

// The span of reveals the arguments ask for, oldest first, or an error.
function span({ p_latest, p_weeks }: Args): number[] | null {
  const latest = Date.parse(p_latest);
  if (!(p_weeks >= 1 && p_weeks <= 26) || latest > Date.now()) return null;
  return Array.from({ length: p_weeks }, (_, index) => latest - (p_weeks - 1 - index) * WEEK);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(THURSDAY));
  asked = [];
  weekRows = {};
  // One account per join week, which picked every week since.
  cohortRows = (args) =>
    (span(args) ?? []).flatMap((first, index, all) =>
      all.slice(index).map((_, later) => ({ first_reveal_at: new Date(first).toISOString(), week: later + 1, accounts: 1, picked: 1 })),
    );
  failing = null;
  fake().client.rpc = ((name: string, args: Args) => {
    asked.push({ name, args });
    if (name === failing) return Promise.resolve({ data: null, error: { code: "PGRST202", message: "down" } });
    const reveals = span(args);
    if (!reveals) return Promise.resolve({ data: null, error: { code: "22023", message: "refused" } });
    const data =
      name === "admin_cohorts"
        ? cohortRows(args)
        : reveals.map((at) => {
            const iso = new Date(at).toISOString();
            return { reveal_at: iso, ...BUSY, ...weekRows[iso.slice(0, 10)] };
          });
    return Promise.resolve({ data, error: null });
  }) as never;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadRetention's weeks", () => {
  it("takes each chart's figures from its own columns, oldest week first", async () => {
    weekRows = {
      "2026-12-13": { picked: 11, previous_picked: 10, picked_again: 9, new_accounts: 6, new_picked: 2, opened: 1 },
      "2026-12-20": { picked: 21, previous_picked: 11, picked_again: 8, new_accounts: 5, new_picked: 4, opened: 13 },
    };
    const retention = await loadRetention("30");
    expect(retention.pickedAgain.slice(-2)).toEqual([
      { revealAt: reveal("2026-12-13"), count: 9, outOf: 10 },
      { revealAt: reveal("2026-12-20"), count: 8, outOf: 11 },
    ]);
    expect(retention.firstPicks.slice(-2)).toEqual([
      { revealAt: reveal("2026-12-13"), count: 2, outOf: 6 },
      { revealAt: reveal("2026-12-20"), count: 4, outOf: 5 },
    ]);
    expect(retention.revealOpens.slice(-2)).toEqual([
      { revealAt: reveal("2026-12-13"), count: 1, outOf: 11 },
      { revealAt: reveal("2026-12-20"), count: 13, outOf: 21 },
    ]);
  });

  it.each([
    ["on a Thursday, the four Sundays since 25 November", THURSDAY, "2026-11-29", "2026-12-20", 4],
    ["a reveal on the first of the 30 days included", "2026-12-28T05:00:00.000Z", "2026-11-29", "2026-12-27", 5],
    ["by Brisbane's date, not UTC's", "2026-12-28T15:00:00.000Z", "2026-12-06", "2026-12-27", 4],
    ["not today's reveal a minute before it", "2026-12-27T02:59:00.000Z", "2026-11-29", "2026-12-20", 4],
    ["today's reveal from the moment it happens", "2026-12-27T03:00:00.000Z", "2026-11-29", "2026-12-27", 5],
  ])("covers the revealed weeks in the last 30 Brisbane days: %s", async (_what, now, first, last, count) => {
    vi.setSystemTime(new Date(now));
    const { pickedAgain, firstPicks, revealOpens } = await loadRetention("30");
    for (const weeks of [pickedAgain, firstPicks, revealOpens]) {
      expect(weeks).toHaveLength(count);
      expect([days(weeks)[0], days(weeks).at(-1)]).toEqual([first, last]);
    }
  });

  it("covers the revealed weeks in the last 90 Brisbane days", async () => {
    // From 26 September: 27 Sep to 20 Dec is 13 reveals.
    const { pickedAgain, firstPicks, revealOpens } = await loadRetention("90");
    for (const weeks of [pickedAgain, firstPicks, revealOpens]) {
      expect(weeks).toHaveLength(13);
      expect([days(weeks)[0], days(weeks).at(-1)]).toEqual(["2026-09-27", "2026-12-20"]);
    }
  });

  it("covers the last 26 revealed weeks for All time", async () => {
    const { pickedAgain, firstPicks, revealOpens } = await loadRetention("all");
    for (const weeks of [pickedAgain, firstPicks, revealOpens]) {
      expect(weeks).toHaveLength(26);
      expect([days(weeks)[0], days(weeks).at(-1)]).toEqual(["2026-06-28", "2026-12-20"]);
    }
  });

  it("leaves out each chart's own empty weeks at the start, keeping later ones as gaps", async () => {
    weekRows = {
      "2026-11-29": { previous_picked: 0, picked_again: 0, new_accounts: 0, new_picked: 0, picked: 0, opened: 0 },
      "2026-12-06": { previous_picked: 0, picked_again: 0 },
      "2026-12-13": { new_accounts: 0, new_picked: 0 },
    };
    const retention = await loadRetention("30");
    expect(days(retention.pickedAgain)).toEqual(["2026-12-13", "2026-12-20"]);
    expect(days(retention.firstPicks)).toEqual(["2026-12-06", "2026-12-13", "2026-12-20"]);
    expect(retention.firstPicks[1]).toEqual({ revealAt: reveal("2026-12-13"), count: 0, outOf: 0 });
    expect(days(retention.revealOpens)).toEqual(["2026-12-06", "2026-12-13", "2026-12-20"]);
  });

  it("leaves reveals with no final open figure (untracked, or under a day old) out of the open rate only", async () => {
    weekRows = { "2026-11-29": { opened: null }, "2026-12-06": { opened: 0 }, "2026-12-20": { opened: null } };
    const retention = await loadRetention("30");
    expect(retention.revealOpens).toEqual([
      { revealAt: reveal("2026-12-06"), count: 0, outOf: 8 },
      { revealAt: reveal("2026-12-13"), count: 7, outOf: 8 },
    ]);
    expect(retention.pickedAgain).toHaveLength(4);
  });

  it("gives when tracking of opens began", async () => {
    expect((await loadRetention("30")).opensTrackedSince).toBe(Date.parse(TRACKED_SINCE));
  });

  it("only ever asks about reveals that have happened, ending at the latest one", async () => {
    await loadRetention("30");
    expect(asked.map((call) => call.name).sort()).toEqual(["admin_cohorts", "admin_retention_weeks"]);
    for (const { args } of asked) expect(Date.parse(args.p_latest)).toBe(reveal("2026-12-20"));
  });
});

describe("loadRetention's cohorts", () => {
  it.each<ActivityRange>(["30", "90", "all"])("gives the latest 26 join weeks, newest first, whatever the period (%s)", async (range) => {
    const { cohorts } = await loadRetention(range);
    expect(cohorts).toHaveLength(26);
    expect(cohorts[0]).toEqual({ firstRevealAt: reveal("2026-12-20"), accounts: 1, picked: [1] });
    expect(cohorts[25]).toEqual({ firstRevealAt: reveal("2026-06-28"), accounts: 1, picked: Array(26).fill(1) });
  });

  it("puts each join week's rows together", async () => {
    cohortRows = () => [
      { first_reveal_at: "2026-12-13T03:00:00+00:00", week: 1, accounts: 5, picked: 4 },
      { first_reveal_at: "2026-12-13T03:00:00+00:00", week: 2, accounts: 5, picked: 0 },
      { first_reveal_at: "2026-12-20T03:00:00+00:00", week: 1, accounts: 2, picked: 1 },
    ];
    expect((await loadRetention("30")).cohorts).toEqual([
      { firstRevealAt: reveal("2026-12-20"), accounts: 2, picked: [1] },
      { firstRevealAt: reveal("2026-12-13"), accounts: 5, picked: [4, 0] },
    ]);
  });
});

describe("loadRetention when the database can't answer", () => {
  it.each(["admin_retention_weeks", "admin_cohorts"])("throws when %s fails", async (name) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    failing = name;
    const outcome = await loadRetention("30").then(
      () => "loaded",
      () => "threw",
    );
    expect(outcome).toBe("threw");
  });
});
