// The agent's sixth tool, read_report (src/features/agents/tools.ts): one
// weekly report, for a date or the latest, with what became of its
// recommendations.
import { beforeEach, expect, it, vi } from "vitest";
import "./pretend-claude";
import { runAgentTool } from "@/features/agents/tools";
import { signOut } from "../support/user";
import { OTHER } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { action, goodWords, reports } from "./report-store";
import { LAST_REVEAL_DATE, REVEAL_DATE } from "./report-world";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const read = (input: unknown) => runAgentTool("read_report", input);
const refused = { ok: false, content: expect.stringMatching(/\S/) };
const WORDS = goodWords({
  headline: "The newest headline.",
  actions: [action({ title: "Try a Friday reminder" })],
  tables: [{ title: "Picks by method", columns: ["Method"], rows: [["by carrier pigeon"]] }],
});

beforeEach(() => {
  watchLogs();
  reports.reset();
  reports.add({ words: goodWords({ headline: "An older headline." }) });
  reports.add({ reveal_date: REVEAL_DATE, words: WORDS, published_at: "2027-01-04T03:36:00.000Z" });
  reports.recommend({ title: "Try a Friday reminder", reveal_date: REVEAL_DATE, status: "done", note: "Shipped on Tuesday", decided_by: OTHER, decided_at: "2027-01-05T01:00:00.000Z" });
});

it("gives the report for a date: its words, its figures and what became of its recommendations", async () => {
  const { ok, content } = await read({ reveal_date: REVEAL_DATE });
  expect(ok, content).toBe(true);
  for (const part of ["The newest headline.", ...WORDS.summary, ...WORDS.insights.retention, "Try a Friday reminder", "by carrier pigeon", "754", "done", "Shipped on Tuesday"]) expect(content).toContain(part);
  expect(content).not.toContain("An older headline.");
});

it("gives an older one when asked, and the latest without a date", async () => {
  expect(await read({ reveal_date: LAST_REVEAL_DATE })).toEqual({ ok: true, content: expect.stringContaining("An older headline.") });
  expect(await read({})).toEqual({ ok: true, content: expect.stringContaining("The newest headline.") });
});

it("never says who marked a recommendation", async () => {
  const { content } = await read({ reveal_date: REVEAL_DATE });
  expect(content).toContain("Shipped on Tuesday");
  expect(content).not.toMatch(/Otto|22222222-2222/);
});

it("reads as the logged-in admin, so the database checks too", async () => {
  await read({ reveal_date: REVEAL_DATE });
  expect(database.callsOf("agent_read_report").map(({ args, by }) => [args.p_reveal_date, by])).toEqual([[REVEAL_DATE, "user"]]);
  expect(database.dataCalls.filter(({ by }) => by === "server")).toEqual([]);
});

it("says so when there isn't one, or it isn't published yet", async () => {
  reports.add({ reveal_date: "2027-01-10", status: "writing", words: null, figures: null, published_at: null });
  for (const reveal_date of ["2026-01-04", "2027-01-10"]) {
    const { content } = await read({ reveal_date });
    expect(content).toMatch(/no (weekly )?report|isn[’']t|hasn[’']t|not|being written/i);
    expect(content).not.toMatch(/\bnull\b|undefined|no tool/i);
  }
});

it("refuses anything but a date, without asking the database", async () => {
  expect(await read({ reveal_date: REVEAL_DATE })).toMatchObject({ ok: true });
  const before = database.dataCalls.length;
  for (const input of [{ reveal_date: "last week" }, { reveal_date: "2027-13-45" }, { reveal_date: 7 }, { date: REVEAL_DATE }, null, "text"]) expect(await read(input)).toEqual(refused);
  expect(database.dataCalls).toHaveLength(before);
});

it("is for admins only", async () => {
  expect(await read({})).toMatchObject({ ok: true });
  const before = database.dataCalls.length;
  database.notAnAdmin();
  expect(await read({})).toEqual(refused);
  signOut();
  expect(await read({})).toEqual(refused);
  expect(database.dataCalls).toHaveLength(before);
});
