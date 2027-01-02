// What Claude is sent to write a weekly report: the model, its instructions,
// the read-only tools, and everything it's given to start with. Never names,
// or anything about the upcoming reveal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claude } from "./pretend-claude";
import { REPORT_MODEL } from "@/features/agents/claude";
import { REPORT_INSTRUCTIONS } from "@/features/agents/reports/instructions";
import { AGENT_TOOLS } from "@/features/agents/tools";
import { signOut } from "../support/user";
import { ME, OTHER } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { goodWords, look, reports, textsIn, writes, written } from "./report-store";
import { NOW, SECRETS, TODAY, UPCOMING } from "./report-world";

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

// Everything Claude is given before it does anything.
async function given() {
  claude.replies = [look(), writes(goodWords())];
  await written();
  return textsIn(claude.requests[0].messages);
}

it("uses Claude Opus 5.6, with the report's own instructions, for every call", async () => {
  await given();
  expect(REPORT_MODEL).toBe("claude-opus-5-6");
  expect(claude.requests.map(({ model }) => model)).toEqual(["claude-opus-5-6", "claude-opus-5-6"]);
  expect(REPORT_INSTRUCTIONS).toMatch(/\S/);
  for (const { system } of claude.requests) expect(textsIn(system)).toContain(REPORT_INSTRUCTIONS);
});

it("offers the read-only tools, and not saving a plan", async () => {
  await given();
  const names = claude.requests[0].tools.map(({ name }) => name);
  expect(names).toEqual(expect.arrayContaining(AGENT_TOOLS.map(({ name }) => name).filter((name) => name !== "save_plan" && name !== "read_report")));
  expect(names).not.toContain("save_plan");
});

describe("what it's given", () => {
  it("is the saved figures", async () => {
    const words = await given();
    for (const figure of [45, 60, 42, 56, 154, 112, 203, 141, 43, 38, 105]) expect(words).toMatch(new RegExp(`\\b${figure}\\b`));
  });

  it("is the last report's headline", async () => {
    reports.add({ reveal_date: "2026-12-20", words: goodWords({ headline: "An older week." }) });
    reports.add({ words: goodWords({ headline: "Last week was quiet." }) });
    expect(await given()).toContain("Last week was quiet.");
  });

  it("is each recommendation still to be followed up, with its status and note", async () => {
    reports.add();
    reports.recommend({ title: "Try a Friday reminder", measure: "At least 51 people pick", check_on: "2027-01-17" });
    reports.recommend({ title: "Shorten the sign-up", check_on: "2027-01-24", status: "done", note: "Shipped on Tuesday", decided_by: OTHER, decided_at: "2026-12-30T01:00:00.000Z", place: 2 });
    reports.recommend({ title: "An older idea", reveal_date: "2026-12-20", check_on: "2027-02-14" });
    const words = await given();
    for (const part of ["Try a Friday reminder", "At least 51 people pick", "2027-01-17", "Shorten the sign-up", "Shipped on Tuesday", "An older idea"]) expect(words).toContain(part);
    expect(words.slice(words.indexOf("Try a Friday reminder"))).toMatch(/open/i);
    expect(words).toMatch(/done/i);
  });

  it("isn't one whose check date passed before the last report", async () => {
    reports.add();
    reports.recommend({ title: "Long since checked", reveal_date: "2026-12-06", check_on: "2026-12-20" });
    reports.recommend({ title: "Still to check", check_on: "2027-01-17" });
    const words = await given();
    expect(words).toContain("Still to check");
    expect(words).not.toContain("Long since checked");
  });

  it.each(["open", "done"])("follows up one that's %s until the first report on or after its check date, whenever it was marked", async (status) => {
    // The last report was written on 28 December, and this one on 4 January.
    reports.add();
    const marked = status === "done" ? { decided_by: OTHER, decided_at: "2026-12-16T01:00:00.000Z" } : {};
    const dates = { "Checked in the last one": "2026-12-28", "Due the day after": "2026-12-29", "Due in between": "2027-01-02", "Due today": "2027-01-04", "Due later": "2027-01-24" };
    Object.entries(dates).forEach(([title, check_on], index) => reports.recommend({ title, check_on, reveal_date: "2026-12-13", place: index + 1, status, ...marked }));
    const words = await given();
    for (const title of ["Due the day after", "Due in between", "Due today", "Due later"]) expect(words).toContain(title);
    expect(words).not.toContain("Checked in the last one");
  });

  it("never has a dropped one as if it were still wanted", async () => {
    reports.add();
    reports.recommend({ title: "Still wanted", check_on: "2027-01-17" });
    reports.recommend({ title: "A podcast", check_on: "2027-01-17", status: "dropped", decided_by: ME, decided_at: "2026-12-30T01:00:00.000Z" });
    const words = await given();
    expect(words).toContain("Still wanted");
    if (words.includes("A podcast")) expect(words).toMatch(/dropped/i);
  });

  it("is the titles of pull requests merged since the last report, however long ago they were opened", async () => {
    reports.add(); // published on 28 December
    reports.pulls = [
      { number: 901, title: "A brighter stereo", opened_at: "2026-12-29T01:00:00.000Z", merged_at: "2026-12-30T01:00:00.000Z" },
      { number: 900, title: "Long in the making", opened_at: "2026-12-02T01:00:00.000Z", merged_at: "2027-01-02T01:00:00.000Z" },
      { number: 899, title: "Already reported", opened_at: "2026-12-20T01:00:00.000Z", merged_at: "2026-12-21T01:00:00.000Z" },
      { number: 902, title: "Not merged yet", opened_at: "2026-12-31T01:00:00.000Z", merged_at: null },
    ];
    const words = await given();
    for (const title of ["A brighter stereo", "Long in the making"]) expect(words).toContain(title);
    for (const title of ["Already reported", "Not merged yet"]) expect(words).not.toContain(title);
  });
});

describe("what it's never given", () => {
  it("is a name, an email, or who marked a recommendation", async () => {
    reports.add();
    reports.recommend({ status: "done", note: "Shipped on Tuesday", check_on: "2027-01-17", decided_by: OTHER, decided_at: "2026-12-30T01:00:00.000Z" });
    expect(await given()).toContain("Shipped on Tuesday");
    for (const { raw } of claude.requests) for (const secret of [...SECRETS, "Otto", OTHER]) expect(raw).not.toContain(secret);
  });

  it("is anything about the upcoming reveal, or a day that isn't over", async () => {
    await given();
    for (const { raw } of claude.requests) for (const number of [...Object.values(UPCOMING), ...Object.values(TODAY)]) expect(raw).not.toContain(String(number));
  });
});

describe("its instructions", () => {
  it.each<[string, RegExp[]]>([
    ["put retention and engagement before new users", [/retention/i, /engagement/i, /(before|ahead of|over|above|more than|first)[^.]*(new (users|people|accounts)|growth|sign-?ups)|(new (users|people|accounts)|growth|sign-?ups)[^.]*(after|last|second|below)/i]],
    ["give the count beside a percentage", [/percent|%/i, /count|how many|number of people|\bof\b [^.]*\)/i]],
    ["not call a change of 1 or 2 people a trend", [/\b(1 or 2|one or two)\b/i, /trend/i]],
    ["compare only complete periods", [/complete|whole|finished/i]],
    ["separate what the figures show from what might explain it", [/expla(in|nation)|cause|reason/i, /show/i]],
    ["describe only groups of at least 3", [/\b(3|three)\b/i, /group|people/i]],
    ["keep the headline to counts, with nobody's name, as it shows on a lock screen", [/headline[^\n]*lock screen|lock screen[^\n]*headline/i, /\b(counts?|figures?|numbers?)\b/i, /\b(no|not|never|nobody|without|don[’']t)\b[^.\n]*\bnames?\b/i]],
    ["say what happened to past recommendations", [/recommendation/i, /\bdone\b/i, /pull request/i, /dropped/i]],
  ])("%s", (_what, parts) => {
    for (const part of parts) expect(REPORT_INSTRUCTIONS).toMatch(part);
  });
});
