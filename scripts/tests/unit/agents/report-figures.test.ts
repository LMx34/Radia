// The figures the app works out for a weekly report (reportFigures in
// src/features/agents/reports/figures.ts), from the dashboard's own functions
// as the app's server, as nobody is logged in. The database is a pretend one
// (./report-world.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportFigures } from "@/features/agents/reports/figures";
import { signOut } from "../support/user";
import { database } from "./database";
import { watchLogs } from "./logs";
import { againAt, brisbane, fillWorld, NOW, OPEN_MIX, peopleOn, picksAt, REVEAL, TODAY, UPCOMING } from "./report-world";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const WEEK = 7 * 86_400_000;
const dateOf = (weeks: number) => new Date(REVEAL - weeks * WEEK).toISOString().slice(0, 10);
// Oldest first, whichever way round they're given.
const inOrder = <Row extends object>(rows: readonly Row[] | undefined, by: keyof Row) => [...(rows ?? [])].sort((one, other) => (String(one[by]) < String(other[by]) ? -1 : 1));
const picked = (weeks: number) => ({ count: picksAt(weeks).picked, outOf: picksAt(weeks).eligible });
const again = (weeks: number) => ({ count: againAt(weeks).picked_again, outOf: againAt(weeks).previous_picked });

function start(now = NOW, world: Parameters<typeof fillWorld>[0] = {}) {
  vi.setSystemTime(now);
  database.reset();
  database.notAnAdmin();
  fillWorld(world);
}

beforeEach(() => {
  watchLogs();
  signOut();
  vi.useFakeTimers({ toFake: ["Date"] });
  start();
  return () => vi.useRealTimers();
});

describe("the headline figures", () => {
  it("are the latest reveal's and the last 7 complete days', each with the week before's", async () => {
    expect(await reportFigures(REVEAL, NOW)).toMatchObject({
      headline: {
        picked: { now: { count: 45, outOf: 60 }, before: { count: 42, outOf: 56 } },
        pickedAgain: { now: { count: 35, outOf: 42 }, before: { count: 32, outOf: 39 } },
        dailyActive: { now: 12, before: 9 },
        visits: { now: 154, before: 112 },
        plays: { now: 203, before: 141 },
        accounts: { now: 43, before: 38 },
        newAccounts: { now: 5, before: 8 },
      },
    });
  });

  it("count accounts by the day they joined, never from the Users page, which has names", async () => {
    expect(await reportFigures(REVEAL, NOW)).toMatchObject({ headline: { accounts: { now: 43, before: 38 }, newAccounts: { now: 5, before: 8 } } });
    expect(database.callsOf("agent_join_days").map(({ by }) => by)).toContain("server");
    expect(database.callsOf("admin_users")).toEqual([]);
  });

  it("use the 7 complete days before the report, whichever day it's written", async () => {
    const wednesday = brisbane("2027-01-06T09:00");
    start(wednesday);
    // Wednesday 30 December to Tuesday 5 January, and the 7 days before.
    expect(await reportFigures(REVEAL, wednesday)).toMatchObject({ headline: { visits: { now: 21 + 23 + 24 + 19 + 25 + 10 + 10, before: 15 + 16 + 18 + 14 + 16 + 20 + 22 } } });
  });

  it("are nothing, not 0, where there's nothing to compare with", async () => {
    // The first report: Radia began on the Thursday before.
    const monday = brisbane("2026-11-30T13:30");
    start(monday);
    expect(await reportFigures(brisbane("2026-11-29T13:00"), monday)).toMatchObject({
      headline: { picked: { now: picked(5), before: null }, pickedAgain: { now: null, before: null }, dailyActive: { before: null }, visits: { before: null }, plays: { before: null } },
    });
  });
});

describe("the charts", () => {
  it("have the last 8 reveals, and the last 28 complete days", async () => {
    start(NOW, { launch: "2026-09-01" });
    const { charts } = await reportFigures(REVEAL, NOW);
    const weeks = [7, 6, 5, 4, 3, 2, 1, 0];
    expect(inOrder(charts?.picked, "revealDate")).toEqual(weeks.map((week) => ({ revealDate: dateOf(week), ...picked(week) })));
    expect(inOrder(charts?.pickedAgain, "revealDate")).toEqual(weeks.map((week) => ({ revealDate: dateOf(week), ...again(week) })));
    const days = Array.from({ length: 28 }, (_, index) => new Date(Date.parse("2026-12-07") + index * 86_400_000).toISOString().slice(0, 10));
    expect(inOrder(charts?.dailyActive, "day")).toEqual(days.map((day) => ({ day, people: peopleOn(day) })));
  });

  it("never make up a 0 for a reveal from before there was anyone to measure", async () => {
    const { charts } = await reportFigures(REVEAL, NOW);
    expect(inOrder(charts?.picked, "revealDate").filter(({ outOf }) => outOf > 0).map(({ revealDate }) => revealDate)).toEqual([5, 4, 3, 2, 1, 0].map(dateOf));
    expect([...charts.picked, ...charts.pickedAgain].filter(({ outOf }) => outOf === 0)).toEqual([]);
  });
});

describe("the Midweek Mixes", () => {
  const MIX = (opensOn: string, answers: number) => expect.objectContaining({ opensOn, answers, eligible: answers * 2, opened: answers + 20 });

  it("are the last 4 that have closed", async () => {
    const { mixes } = await reportFigures(REVEAL, NOW);
    expect(inOrder(mixes, "opensOn")).toEqual([MIX("2026-12-08", 102), MIX("2026-12-15", 103), MIX("2026-12-22", 104), MIX("2026-12-29", 105)]);
  });

  it("leave out one that's still open", async () => {
    const wednesday = brisbane("2027-01-06T09:00");
    start(wednesday);
    const figures = await reportFigures(REVEAL, wednesday);
    expect(inOrder(figures.mixes, "opensOn").map(({ opensOn }) => opensOn)).toEqual(["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
    expect(JSON.stringify(figures)).not.toMatch(new RegExp(`${OPEN_MIX.answers}|${OPEN_MIX.prompt}`));
  });

  it("can be none", async () => {
    start(NOW, { mixes: [] });
    expect(await reportFigures(REVEAL, NOW)).toMatchObject({ mixes: [], headline: { plays: { now: 203 } } });
  });
});

it("say nothing about the upcoming reveal, or the day that isn't over", async () => {
  const figures = JSON.stringify(await reportFigures(REVEAL, NOW));
  expect(figures).toContain("154");
  for (const number of [...Object.values(UPCOMING), ...Object.values(TODAY)]) expect(figures).not.toContain(String(number));
});

it.each(["admin_pick_rate", "admin_retention_weeks", "admin_daily_activity", "admin_daily_playbacks", "admin_mix_prompts", "agent_join_days"])("fail when one can't be loaded (%s)", async (name) => {
  expect(await reportFigures(REVEAL, NOW)).toHaveProperty("headline");
  database.fail(name, { code: "57014", message: "Too slow" });
  expect(await reportFigures(REVEAL, NOW).then(() => "figures", () => "failed")).toBe("failed");
});
