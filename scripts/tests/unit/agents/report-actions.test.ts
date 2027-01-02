// What admins can do with weekly reports (src/features/agents/actions.ts):
// "Write it now", "Try again", and marking a recommendation. Reports are made
// up here, as on a computer without a key.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markRecommendation, writeReportNow } from "@/features/agents/actions";
import { runAfter } from "../support/next";
import { signOut } from "../support/user";
import { ME } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { reports } from "./report-store";
import { brisbane, NOW, REVEAL_DATE } from "./report-world";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const notifications = vi.hoisted(() => ({ sendReportReady: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

const error = { error: expect.stringMatching(/\S/) };
// Whatever it leaves to finish after it has answered is finished too.
const writeNow = async () => {
  const result = await writeReportNow();
  await runAfter();
  return result;
};
const going = { status: "writing", reveal_date: REVEAL_DATE, words: null, published_at: null, run: "20000000-0000-4000-8000-aaaaaaaaaaaa" } as const;
const failed = { status: "failed", reveal_date: REVEAL_DATE, words: null, published_at: null, problem: "Claude was busy.", tries: 3 } as const;

let logs: () => string;
beforeEach(() => {
  logs = watchLogs();
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(NOW);
  reports.reset();
  notifications.sendReportReady.mockResolvedValue(0);
  return () => void vi.useRealTimers();
});

describe("Write it now", () => {
  it("writes the latest reveal's report when there isn't one", async () => {
    expect(await writeNow()).toEqual({});
    expect(reports.only()).toMatchObject({ reveal_date: REVEAL_DATE, status: "published" });
  });

  it("works on any later day until the next reveal", async () => {
    vi.setSystemTime(brisbane("2027-01-09T20:00"));
    expect(await writeNow()).toEqual({});
    expect(reports.only()).toMatchObject({ reveal_date: REVEAL_DATE, status: "published" });
  });

  it("tries again when it failed", async () => {
    reports.add(failed);
    expect(await writeNow()).toEqual({});
    expect(reports.only().status).toBe("published");
  });

  it.each<[string, () => unknown]>([
    ["there's one already", () => reports.add({ reveal_date: REVEAL_DATE })],
    ["it's being written", () => reports.add({ ...going, since: Date.now() - 60_000 })],
    ["the reveal is less than 24 hours old", () => vi.setSystemTime(brisbane("2027-01-04T12:30"))],
    ["the live site has no key", () => vi.stubEnv("VERCEL_ENV", "production")],
  ])("is refused, and changes nothing, when %s", async (_when, set) => {
    set();
    const before = structuredClone(reports.all);
    expect(await writeNow()).toEqual(error);
    expect(reports.all).toEqual(before);
  });
});

describe("marking a recommendation", () => {
  it.each(["done", "dropped", "open"] as const)("saves it as %s with its note, as the admin", async (status) => {
    const { id } = reports.recommend({ status: status === "open" ? "done" : "open" });
    expect(await markRecommendation(id, status, "Shipped on Tuesday")).toEqual({});
    expect(reports.recommendations[0]).toMatchObject({ status, note: "Shipped on Tuesday", decided_by: ME });
    expect(database.callsOf("agent_mark_recommendation").map(({ by }) => by)).toEqual(["user"]);
  });

  it("can have no note, or one of 500 characters", async () => {
    const { id } = reports.recommend();
    expect(await markRecommendation(id, "done", "")).toEqual({});
    expect(reports.recommendations[0]).toMatchObject({ status: "done" });
    expect(reports.recommendations[0].note ?? "").toBe("");
    expect(await markRecommendation(id, "done", "n".repeat(500))).toEqual({});
    expect(reports.recommendations[0].note).toHaveLength(500);
  });

  it("is refused with a longer note, another status, or one that doesn't exist", async () => {
    const { id } = reports.recommend();
    const before = structuredClone(reports.recommendations);
    expect(await markRecommendation(id, "done", "n".repeat(501))).toEqual(error);
    expect(await markRecommendation(id, "maybe" as never, "")).toEqual(error);
    expect(await markRecommendation("99999999-9999-4999-8999-999999999999", "done", "")).toEqual(error);
    expect(reports.recommendations).toEqual(before);
  });

  it("says it couldn't when the database fails, without its words, and logs neither them nor the note", async () => {
    const { id } = reports.recommend();
    for (const breaks of [
      () => database.fail("agent_mark_recommendation", { code: "57014", message: "raw-database-words near private-note" }),
      () => database.throwFrom("agent_mark_recommendation", new Error("raw-database-words near private-note")),
    ]) {
      breaks();
      const result = await markRecommendation(id, "done", "private-note");
      expect(result).toEqual(error);
      expect(result.error).not.toMatch(/raw-database-words|private-note/);
    }
    expect(logs()).not.toMatch(/raw-database-words|private-note/);
  });
});

it.each<[string, () => Promise<unknown>]>([
  ["writing one", writeNow],
  ["marking a recommendation", () => markRecommendation(reports.recommend().id, "done", "")],
])("%s is for admins only, checked before anything else", async (_what, run) => {
  const outcome = () => run().catch((thrown: unknown) => thrown);
  database.notAnAdmin();
  expect(await outcome()).toHaveProperty("message", "notFound");
  signOut();
  expect(await outcome()).toMatchObject({ url: "/login" });
  expect(database.dataCalls).toEqual([]);
  expect(reports.all).toEqual([]);
});
