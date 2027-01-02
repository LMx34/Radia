// What holds a weekly report's cost down (src/features/agents/reports/write.ts):
// the rounds of look-ups, 40 US cents, and the reports' share of the month.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costInMicrodollars } from "@/features/agents/cost";
import { claude, type Usage } from "./pretend-claude";
import { signOut } from "../support/user";
import { store } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { goodWords, keepsLooking, look, reports, resultsIn, wait, write, writes, written } from "./report-store";
import { NOW } from "./report-world";
import { timeline } from "./timeline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const notifications = vi.hoisted(() => ({ sendReportReady: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

const MODEL = "claude-opus-5-6";
// Opus writes a million tokens for 20 US dollars.
const costing = (cents: number): Usage => ({ input_tokens: 0, output_tokens: cents * 500 });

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

describe("the rounds of look-ups", () => {
  it("can be 12, and then the report", async () => {
    claude.replies = [...Array.from({ length: 12 }, () => look()), writes(goodWords())];
    await written();
    expect(database.callsOf("agent_query")).toHaveLength(12);
  });

  it("are never more than 12: then it writes with what it has", async () => {
    claude.replies = keepsLooking(goodWords());
    await written();
    expect(database.callsOf("agent_query")).toHaveLength(12);
  });

  it("are counted over the whole report, not each call of the timer", async () => {
    claude.replies = [...Array.from({ length: 8 }, () => look()), { status: 529 }];
    await write();
    expect(resultsIn(reports.only().messages)).toHaveLength(8);
    wait(10);
    claude.replies = keepsLooking(goodWords());
    await written();
    expect(database.callsOf("agent_query")).toHaveLength(12);
  });
});

describe("40 US cents", () => {
  it("is the most a report costs before its look-ups stop, and it writes with what it has", async () => {
    claude.replies = keepsLooking(goodWords(), { usage: costing(15) }, 4);
    await written();
    // 15, 30, then 45 cents.
    const { length } = database.callsOf("agent_query");
    expect(length).toBeGreaterThanOrEqual(2);
    expect(length).toBeLessThanOrEqual(3);
  });

  it("counts what the report cost before it stopped", async () => {
    claude.replies = [look({ usage: costing(39) }), { status: 529 }];
    await write();
    expect(reports.only().microdollars).toBe(390_000);
    wait(10);
    claude.replies = keepsLooking(goodWords(), { usage: costing(2) }, 3);
    await written();
    expect(database.callsOf("agent_query").length).toBeLessThanOrEqual(2);
  });

  it("doesn't stop them any sooner", async () => {
    claude.replies = [look({ usage: costing(19) }), look({ usage: costing(19) }), look({ usage: costing(1) }), writes(goodWords())];
    await written();
    expect(database.callsOf("agent_query")).toHaveLength(3);
  });
});

describe("the money for each call", () => {
  it("is set aside from the reports' share before it's made, settled after, and kept with the report", async () => {
    const usages: Usage[] = [
      { input_tokens: 1_200, output_tokens: 80, cache_creation_input_tokens: 4_000 },
      { input_tokens: 300, output_tokens: 2_500, cache_read_input_tokens: 5_200 },
    ];
    claude.replies = [look({ usage: usages[0] }), writes(goodWords(), { usage: usages[1] })];
    const { microdollars } = await written();
    const order = timeline.flatMap((moment) => (moment.what === "claude" ? ["call"] : moment.what === "database" && moment.name === "agent_set_aside" ? ["set aside"] : []));
    expect(order).toEqual(["set aside", "call", "set aside", "call"]);
    const costs = usages.map((usage) => costInMicrodollars(MODEL, usage));
    expect(store.spending.map(({ purpose, model, settled }) => ({ purpose, model, settled }))).toEqual(costs.map((settled) => ({ purpose: "report", model: MODEL, settled })));
    expect(microdollars).toBe(costs[0] + costs[1]);
  });

  it("is at least the most the call could cost", async () => {
    claude.replies = [look(), writes(goodWords())];
    await written();
    claude.requests.forEach((request, index) => {
      // English is taken at about four characters to a token, which is on the low side.
      const most = costInMicrodollars(MODEL, { input_tokens: 0, cache_creation_input_tokens: Math.floor(JSON.stringify([request.system, request.tools, request.messages]).length / 4), output_tokens: request.max_tokens });
      expect(store.spending[index].aside).toBeGreaterThanOrEqual(most);
    });
  });

  it("is settled at nothing when Claude turns the call away", async () => {
    claude.replies = [{ status: 529 }];
    await write();
    expect(store.spending.map(({ settled }) => settled)).toEqual([0]);
  });
});

describe("when this month's money is used up", () => {
  it("sends nothing, and fails saying so", async () => {
    store.callsLeft = 0;
    for (let call = 0; call < 3; call += 1) {
      expect((await write()).state).not.toBe("published");
      wait(10);
    }
    expect(claude.requests).toEqual([]);
    expect(notifications.sendReportReady).not.toHaveBeenCalled();
    expect(reports.only()).toMatchObject({ status: "failed", problem: expect.stringMatching(/This month[’']s money is used up/) });
  });

  it("sends nothing more when it happens part-way", async () => {
    store.callsLeft = 1;
    claude.replies = [look()];
    expect((await write()).state).not.toBe("published");
    expect(claude.requests).toHaveLength(1);
    expect(reports.only().problem).toMatch(/This month[’']s money is used up/);
  });

  it("sends nothing when the limit couldn't be checked, either", async () => {
    database.fail("agent_set_aside", { code: "57014", message: "Too slow" });
    await write();
    expect(claude.requests).toEqual([]);
    expect(reports.only().status).not.toBe("published");
  });
});
