// Writing the weekly report (writeReport in src/features/agents/reports/write.ts):
// when it's written, one step saved at a time, carrying on after a stop, and
// publishing it. Claude and the database are pretend ones (./pretend-claude.ts
// and ./report-store.ts), and nobody is logged in, as when the timer calls.
// Limits are in report-limits.test.ts, and what goes wrong in
// report-problems.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claude, lookUp, plain } from "./pretend-claude";
import { signOut } from "../support/user";
import { callsTo } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { action, goodWords, look, reports, resultsIn, textsIn, wait, write, writes, written } from "./report-store";
import { brisbane, NOW, REVEAL_DATE } from "./report-world";
import { timeline } from "./timeline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const notifications = vi.hoisted(() => ({ sendReportReady: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(NOW);
  reports.reset();
  database.notAnAdmin();
  signOut();
  notifications.sendReportReady.mockResolvedValue(2);
});
afterEach(() => {
  vi.useRealTimers();
  expect(claude.mistakes).toEqual([]);
});

describe("on Monday at 1:30pm", () => {
  it("writes Sunday's report and publishes it, with nobody logged in", async () => {
    claude.replies = [look(), writes(goodWords())];
    const report = await written();
    expect(report).toMatchObject({ reveal_date: REVEAL_DATE, origin: "written", words: goodWords() });
    expect(report.figures).toMatchObject({ headline: { picked: { now: { count: 45, outOf: 60 } } } });
    expect(callsTo("agent_start_report").map(({ p_reveal_at, p_origin }) => [Date.parse(String(p_reveal_at)), p_origin])).toEqual([[brisbane("2027-01-03T13:00"), "written"]]);
  });

  it("runs Claude's look-ups, with nobody logged in, and gives it what they found", async () => {
    claude.replies = [look(), writes(goodWords())];
    await written();
    expect(database.callsOf("agent_query")).toHaveLength(1);
    expect(claude.requests).toHaveLength(2);
    const [result] = resultsIn(claude.requests[1].messages);
    expect(result.is_error ?? false).toBe(false);
    expect(JSON.stringify(result.content)).toMatch(/found[\s\S]*12/);
  });

  it("lets Claude look up the dashboard's overview, without the Users page's names", async () => {
    claude.replies = [lookUp("get_figures", { section: "overview", period: "30" }), writes(goodWords())];
    await written();
    const [result] = resultsIn(claude.requests[1].messages);
    expect(result.is_error ?? false, JSON.stringify(result.content)).toBe(false);
    expect(JSON.stringify(result.content)).toMatch(/Accounts: 43\. New in the last 7 days: 5 \(the 7 before: 8\)/);
    expect(database.callsOf("agent_join_days").map(({ by }) => by)).toContain("server");
    expect(database.callsOf("admin_users")).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ["query_analytics", { sql: "select 1 as one" }, /found[\s\S]*12/],
    ["search_pull_requests", { state: "merged" }, /A brighter stereo/],
    ["read_pull_request", { number: 901 }, /All about A brighter stereo/],
    ["get_figures", { section: "overview", period: "90" }, /Accounts: 43\b/],
    ["get_figures", { section: "retention", period: "30" }, /\b35\b[\s\S]*\b42\b/],
    ["get_figures", { section: "mix", period: "30" }, /\b105\b/],
    ["get_figures", { section: "notifications", period: "30" }, /\b126\b/],
    ["get_figures", { section: "performance", period: "30" }, /\b719\b/],
    ["get_figures", { section: "golden_records", period: "30" }, /\b347\b/],
    ["get_figures", { section: "feedback_ratings", period: "30" }, /\b612\b/],
  ])("gets an answer from %s (%j), asked as the app's server", async (tool, input, expected) => {
    reports.add();
    reports.recommend({ title: "Try a Friday reminder" });
    reports.pulls = [{ number: 901, title: "A brighter stereo", opened_at: "2026-12-29T01:00:00.000Z", merged_at: "2026-12-30T01:00:00.000Z" }];
    claude.replies = [lookUp(tool, input), writes(goodWords())];
    await written();
    const [result] = resultsIn(claude.requests[1].messages);
    expect(result.is_error ?? false, JSON.stringify(result.content)).toBe(false);
    expect(JSON.stringify(result.content)).toMatch(expected);
    // What it starts with is read by the server too.
    const first = textsIn(claude.requests[0].messages);
    for (const part of ["Last week was quiet.", "Try a Friday reminder", "A brighter stereo"]) expect(first).toContain(part);
    expect(database.dataCalls.filter(({ by }) => by === "user")).toEqual([]);
  });

  it("tells the admins once, with its date and headline, after it's published", async () => {
    notifications.sendReportReady.mockImplementation(async () => {
      expect(reports.only().status).toBe("published");
      return 2;
    });
    claude.replies = [writes(goodWords())];
    await written();
    expect(notifications.sendReportReady.mock.calls).toEqual([[REVEAL_DATE, goodWords().headline]]);
  });

  it("turns its actions into open recommendations, in order", async () => {
    claude.replies = [writes(goodWords({ actions: [action(), action({ title: "Ask for a friend's code" })] }))];
    await written();
    expect(reports.recommendations.map(({ title, place, status }) => [place, title, status])).toEqual([[1, action().title, "open"], [2, "Ask for a friend's code", "open"]]);
  });
});

describe("when a report is written", () => {
  it("is once the reveal is 24 hours old, and not before", async () => {
    claude.replies = [writes(goodWords())];
    for (const early of ["2027-01-03T13:05", "2027-01-04T12:59"]) {
      vi.setSystemTime(brisbane(early));
      expect(await write(), early).toMatchObject({ state: "nothing" });
    }
    expect(reports.all).toEqual([]);
    expect(claude.requests).toEqual([]);
    vi.setSystemTime(brisbane("2027-01-04T13:00"));
    await written();
  });

  it("is once: the timer's later calls leave it, and nobody is told again", async () => {
    claude.replies = [writes(goodWords())];
    const before = { ...(await written()) };
    for (let call = 0; call < 3; call += 1) {
      wait(10);
      await write();
    }
    expect(claude.requests).toHaveLength(1);
    expect(reports.only()).toEqual(before);
    expect(notifications.sendReportReady).toHaveBeenCalledTimes(1);
  });

  it("is once when two start at the same moment, and it's paid for once", async () => {
    claude.replies = [writes(goodWords()), writes(goodWords({ headline: "A second report." }))];
    const both = await Promise.all([write(), write()]);
    expect(both.filter(({ state }) => state === "published")).toHaveLength(1);
    expect(reports.only().status).toBe("published");
    expect(claude.requests).toHaveLength(1);
    expect(callsTo("agent_set_aside")).toHaveLength(1);
    expect(notifications.sendReportReady).toHaveBeenCalledTimes(1);
  });
});

describe("its steps", () => {
  it("are saved as they're done, the figures before Claude is asked", async () => {
    const kept: unknown[] = [];
    const note = () => kept.push([reports.only().figures !== null, resultsIn(reports.only().messages).length]);
    claude.replies = [() => (note(), look()), () => (note(), look()), (request) => (note(), writes(goodWords())(request))];
    await written();
    expect(kept).toEqual([[true, 0], [true, 1], [true, 2]]);
  });

  it("carry on from the last one saved when Claude was busy", async () => {
    claude.replies = [look(), { status: 529 }];
    expect((await write()).state).not.toBe("published");
    const stopped = plain(claude.requests.at(-1)?.messages ?? []);
    expect(resultsIn(reports.only().messages)).toHaveLength(1);

    wait(10);
    claude.replies = [writes(goodWords())];
    await written();
    expect(database.callsOf("agent_query"), "the look-up isn't run again").toHaveLength(1);
    expect(claude.requests).toHaveLength(3);
    expect(plain(claude.requests[2].messages).slice(0, stopped.length)).toEqual(stopped);
  });

  it("stop before Vercel's 5 minutes are up, and the timer's next call carries on", async () => {
    const slow = () => {
      vi.advanceTimersByTime(150_000);
      return look();
    };
    claude.replies = [slow, slow, slow];
    expect(await write()).toEqual({ state: "writing", revealDate: REVEAL_DATE });
    expect(claude.requests.length, "no call starts after 5 minutes").toBeLessThanOrEqual(2);
    expect(reports.only().status).toBe("writing");

    const asked = claude.requests.length;
    vi.setSystemTime(NOW + 10 * 60_000);
    claude.replies = [look(), writes(goodWords())];
    await written();
    expect(database.callsOf("agent_query"), "each look-up is run once").toHaveLength(asked + 1);
    expect(notifications.sendReportReady).toHaveBeenCalledTimes(1);
  });

  it("keep the figures it started with, whatever has changed since", async () => {
    claude.replies = [look(), { status: 529 }];
    await write();
    const { figures } = reports.only();
    expect(figures).toMatchObject({ headline: { accounts: { now: 43 } } });
    database.handle("admin_pick_rate", () => ({ data: [{ eligible: 1, picked: 1 }], error: null }));
    wait(10);
    claude.replies = [writes(goodWords())];
    expect((await written()).figures).toEqual(figures);
  });
});

it("starts nothing from Claude until the report is its own", async () => {
  claude.replies = [writes(goodWords())];
  await written();
  const first = (test: (moment: (typeof timeline)[number]) => boolean) => timeline.findIndex(test);
  const claimed = first((moment) => moment.what === "database" && moment.name === "agent_start_report");
  const asked = first((moment) => moment.what === "claude");
  expect(claimed).toBeGreaterThanOrEqual(0);
  expect(claimed).toBeLessThan(asked);
});
