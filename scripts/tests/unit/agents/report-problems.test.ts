// When writing a weekly report goes wrong (src/features/agents/reports/write.ts):
// what Claude wrote is checked and may be corrected once, three failed tries
// are the end of it, it never throws, and nothing of it reaches the logs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claude, KEY, RAW_ERROR, says, type Reply, type Request } from "./pretend-claude";
import { checkReport } from "@/features/agents/reports/shape";
import { signOut } from "../support/user";
import { store } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { action, goodWords, look, reports, textsIn, wait, write, writes, written } from "./report-store";
import { NOW, REVEAL_DATE } from "./report-world";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const notifications = vi.hoisted(() => ({ sendReportReady: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

let logs: () => string;
beforeEach(() => {
  logs = watchLogs();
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

const BAD: [string, unknown][] = [
  ["a percentage that's wrong", goodWords({ headline: "This week 60% (30 of 40) picked." })],
  ["an anonymous ID", goodWords({ summary: ["Steady.", "Steady.", "Person 3fa9c01be77d came back."] })],
  ["a part missing", { ...goodWords(), insights: undefined }],
  ["too few summary points", goodWords({ summary: ["Steady."] })],
];
const WRONG = BAD[0][1];
// One try of the timer that fails its checks twice.
const failOnce = async () => {
  claude.replies = [writes(WRONG), writes(WRONG)];
  const result = await write();
  wait(10);
  return result;
};

describe.each(BAD)("a report with %s", (_what, bad) => {
  it("is sent back to Claude with what's wrong, and published once it's corrected", async () => {
    claude.replies = [writes(bad), writes(goodWords())];
    const { words } = await written();
    expect(words).toEqual(goodWords());
    expect(claude.requests).toHaveLength(2);
    const told = textsIn(claude.requests[1].messages.at(-1));
    const result = checkReport(bad);
    const problems = result.ok ? [] : result.problems;
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(told).toContain(problem);
  });

  it("isn't published when it's still wrong: that's a failed try", async () => {
    claude.replies = [writes(bad), writes(bad), writes(goodWords())];
    expect((await write()).state).not.toBe("published");
    expect(claude.requests, "it may be corrected once").toHaveLength(2);
    expect(reports.only()).toMatchObject({ tries: 1, words: null });
    expect(notifications.sendReportReady).not.toHaveBeenCalled();
  });
});

describe("three failed tries", () => {
  it("are the end of it: it's marked as failed, with why, and the timer leaves it alone", async () => {
    await failOnce();
    await failOnce();
    expect(reports.only().status).toBe("writing");
    expect(await failOnce()).toEqual({ state: "failed", revealDate: REVEAL_DATE });
    const { status, problem } = reports.only();
    expect(status).toBe("failed");
    expect(problem).toMatch(/\S/);
    expect(problem).not.toMatch(/[{}]|_error|undefined|\[object/);

    const before = claude.requests.length;
    claude.replies = [writes(goodWords())];
    await write();
    expect(claude.requests).toHaveLength(before);
    expect(notifications.sendReportReady).not.toHaveBeenCalled();
  });

  it("can be followed by another when an admin asks for it", async () => {
    for (let time = 0; time < 3; time += 1) await failOnce();
    expect(reports.only().status).toBe("failed");
    claude.replies = [writes(goodWords())];
    expect(await write(true)).toEqual({ state: "published", revealDate: REVEAL_DATE });
    expect(reports.only().words).toEqual(goodWords());
  });
});

it("doesn't start when a figure can't be loaded, which is a failed try", async () => {
  database.fail("admin_daily_activity", { code: "57014", message: "Too slow" });
  expect((await write()).state).not.toBe("published");
  expect(claude.requests).toEqual([]);
  expect(reports.only()).toMatchObject({ tries: 1, figures: null });
});

const FAILURES: [string, Reply][] = [
  ["is overloaded", { status: 529 }],
  ["rejects the key", { status: 401 }],
  ["breaks", { status: 500 }],
  ["stops being reachable part-way through", says("{", { then: "drop" })],
  ["is cut off", says('{"headline": "Three in', { stop: "max_tokens" })],
  ["refuses", says("I can't", { stop: "refusal" })],
  ["writes something that isn't a report", says("Here is your report. It was a good week.")],
];
it.each(FAILURES)("publishes nothing when Claude %s, and the next call can still write it", async (_what, failure) => {
  claude.replies = [failure, failure];
  expect((await write()).state).not.toBe("published");
  expect(reports.only()).toMatchObject({ status: "writing", words: null });
  expect(reports.only().problem ?? "").not.toContain(RAW_ERROR);
  expect(notifications.sendReportReady).not.toHaveBeenCalled();
  wait(10);
  claude.replies = [writes(goodWords())];
  await written();
});

it("never publishes a whole report that was cut off as it ended", async () => {
  claude.replies = [writes(goodWords(), { stop: "max_tokens" }), writes(goodWords(), { stop: "max_tokens" })];
  expect((await write()).state).not.toBe("published");
  expect(reports.only().words).toBeNull();
});

describe("when the notification can't be sent", () => {
  it.each<[string, () => void]>([
    ["it reaches nobody", () => notifications.sendReportReady.mockResolvedValue(0)],
    ["sending throws", () => notifications.sendReportReady.mockRejectedValue(new Error("down"))],
  ])("the report stays published, and it isn't sent again (%s)", async (_how, breaks) => {
    breaks();
    claude.replies = [writes(goodWords())];
    await written();
    notifications.sendReportReady.mockResolvedValue(2);
    wait(10);
    await write();
    expect(reports.only().status).toBe("published");
    expect(notifications.sendReportReady).toHaveBeenCalledTimes(1);
  });
});

describe("when the database fails", () => {
  it.each(["agent_start_report", "agent_save_report_step", "agent_publish_report", "agent_set_aside"])("it never throws or says it's published, and a later call writes it (%s)", async (name) => {
    for (const breaks of [() => database.fail(name, { code: "57014", message: RAW_ERROR }), () => database.throwFrom(name, new Error(RAW_ERROR))]) {
      reports.reset();
      database.notAnAdmin();
      notifications.sendReportReady.mockClear();
      breaks();
      claude.replies = [writes(goodWords())];
      expect((await write()).state).not.toBe("published");
      expect(notifications.sendReportReady).not.toHaveBeenCalled();
      for (const report of reports.all) expect(report.problem ?? "").not.toContain(RAW_ERROR);
      (name === "agent_set_aside" ? store : reports).restore(name);
      wait(10);
      claude.replies = [writes(goodWords())];
      await written();
    }
  });
});

it("never writes the report, notes, look-ups or the key to the logs", async () => {
  const mine = goodWords({ headline: "private-headline", actions: [action({ title: "private-action" })] });
  const script = (): (Reply | ((request: Request) => Reply))[] => [look(), writes(mine)];
  const ready = () => {
    reports.reset();
    database.notAnAdmin();
    reports.add({ words: goodWords({ headline: "private-last" }) });
    reports.recommend({ title: "private-past", note: "private-note", check_on: "2027-02-14" });
    database.answer("agent_query", [{ rows: [{ found: "private-result" }], truncated: false, problem: null }]);
  };
  ready();
  claude.replies = script();
  expect(await write()).toMatchObject({ state: "published" });
  for (const [, failure] of FAILURES) {
    ready();
    claude.replies = [look(), failure, failure];
    await write();
  }
  for (const name of ["agent_start_report", "agent_save_report_step", "agent_publish_report", "agent_report_failed", "agent_read_report", "agent_list_recommendations"]) {
    for (const how of ["fail", "throw"]) {
      ready();
      if (how === "fail") database.fail(name, { code: "XX000", message: "near private-headline private-note" });
      else database.throwFrom(name, new Error("near private-headline private-note"));
      claude.replies = script();
      await write();
    }
  }
  expect(logs()).not.toMatch(/private-/);
  expect(logs()).not.toContain(KEY);
  expect(logs()).not.toContain(RAW_ERROR);
});
