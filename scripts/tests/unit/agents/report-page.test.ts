// One weekly report (src/app/admin/agents/reports/[date]/page.tsx): what it
// says and in what order, what's missing, and marking its recommendations.
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./pretend-claude";
import { all } from "../admin/outline";
import { resetHooks } from "../posts/hooks-kit";
import { signOut } from "../support/user";
import { ME, OTHER } from "./chat-store";
import { browser, finished, hrefs, inLayout, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";
import { mark, wideTables, withDate } from "./report-screen";
import { action, goodWords, reports, someFigures } from "./report-store";
import { LAST_REVEAL_DATE, NOW, REVEAL_DATE } from "./report-world";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("recharts", async (original) => ({ ...(await original<object>()), ...(await import("../admin/recharts")) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const actions = vi.hoisted(() => ({ syncNow: vi.fn(), deleteChat: vi.fn(), deletePlan: vi.fn(), writeReportNow: vi.fn(), markRecommendation: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => "/admin/agents/reports/2027-01-03", useSearchParams: () => new URLSearchParams() }));

const { default: ReportPage } = await import("@/app/admin/agents/reports/[date]/page");
const open = async (date = REVEAL_DATE) => {
  resetHooks();
  return openScreen(await inLayout(await withDate(ReportPage, date)));
};
const WORDS = goodWords({
  headline: "Three in four picked.",
  summary: ["Picking held steady.", "More people came back.", "The mix did well."],
  actions: [action({ title: "Try a Friday reminder" })],
  follow_ups: [{ title: "Shorten the sign-up", done: true, outcome: "Nine more people finished it." }],
  insights: { retention: ["Most pickers returned."], engagement: ["Evenings are busiest."], growth: ["Invites bring most people."] },
  tables: [{ title: "Picks by method", columns: ["Method", "People"], rows: [["by carrier pigeon", "several"]] }],
});
const published = (changes: Parameters<typeof reports.add>[0] = {}) => reports.add({ reveal_date: REVEAL_DATE, words: WORDS, microdollars: 230_000, published_at: "2027-01-04T03:36:00.000Z", ...changes });
const recommend = (changes: Parameters<typeof reports.recommend>[0] = {}) => reports.recommend({ ...action({ title: "Try a Friday reminder" }), reveal_date: REVEAL_DATE, ...changes });

beforeEach(() => {
  watchLogs();
  browser.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  reports.reset();
  actions.markRecommendation.mockResolvedValue({});
  return () => void vi.useRealTimers();
});

describe("a report", () => {
  it("has its headline and summary first, then the figures, the actions, and what happened to past ones", async () => {
    published();
    recommend();
    const words = (await open()).words();
    const order = ["Three in four picked.", "Picking held steady.", "754", "Try a Friday reminder", "Nine more people finished it."];
    for (const part of [...order, "More people came back.", "The mix did well.", "Shorten the sign-up"]) expect(words).toContain(part);
    const places = order.map((part) => words.indexOf(part));
    expect(places).toEqual([...places].sort((one, other) => one - other));
  });

  it("has the six figures, each with the week before's", async () => {
    published();
    const words = (await open()).words();
    expect(words).toMatch(/\b45\b|75%/);
    expect(words).toMatch(/\b35\b|85%/);
    for (const figure of ["12.4", "754", "803", "143"]) expect(words).toContain(figure);
    // The week before's, or how far it has moved since: "+142", "up 23%" or "3 points".
    const moved = (by: string) => new RegExp(`(\\+|\\bup (by )?|[▲↑] ?)(${by})(?![\\d.])|\\b(${by}) ?(points?|pts?|more)\\b`, "i");
    for (const [before, change] of [["75%", /no change|unchanged|\bsame\b|[+±]0\b/i], ["82%", moved("3|3\\.3")], ["9.1", moved("3\\.3|36%")], ["612", moved("142|23%")], ["641", moved("162|25%")], ["138", moved("5|4%")]] as const) {
      expect(words.includes(before) || change.test(words), `${before}, the week before`).toBe(true);
    }
  });

  it("has all there is to each action", async () => {
    published();
    recommend({ area: "Outreach", effort: "High", confidence: "Medium" });
    const words = (await open()).words();
    const { what, evidence, measure } = action();
    for (const part of [what, evidence, measure, "Outreach", "High", "Medium"]) expect(words).toContain(part);
    expect(words).toMatch(/2027-01-17|\b17 Jan/);
  });

  it("has its three sections, with their insights and the tables", async () => {
    published();
    const screen = await open();
    for (const part of ["Retention", "Most pickers returned.", "Engagement", "Evenings are busiest.", "Growth", "Invites bring most people.", "Picks by method", "by carrier pigeon", "several"]) expect(screen.words()).toContain(part);
    // The last Midweek Mixes' answers.
    for (const answers of ["161", "162"]) expect(screen.words()).toContain(answers);
  });

  it("has charts of picks per reveal, of picking again and of daily active people", async () => {
    published();
    const page = (await open()).page();
    const drawn = all(page, "rc-series").map((series) => JSON.stringify((JSON.parse(series.attributes["data-is"]) as { values: unknown }).values));
    expect(all(page, "rc-chart").length).toBeGreaterThanOrEqual(3);
    expect(drawn).toContain("[31,38,45]");
    // Picking again: how many, or the percentage.
    const again = drawn.map((values) => JSON.stringify((JSON.parse(values) as unknown[]).map((value) => (typeof value === "number" ? Math.round(value) : value))));
    expect(again.some((values) => values === "[23,29,35]" || values === "[70,78,85]"), drawn.join(" ")).toBe(true);
    expect(drawn).toContain("[14,19,24]");
  });

  it("says what it cost, and offers to ask about it", async () => {
    published();
    const screen = await open();
    expect(screen.words()).toMatch(/\b23(\.0+)?\s?(¢|c\b|US cents|cents)/);
    expect(hrefs(screen.page())).toContain(`/admin/agents?report=${REVEAL_DATE}`);
  });

  it("never makes the page scroll sideways: its tables scroll by themselves", async () => {
    published();
    const page = (await open()).page();
    expect(all(page, "table").length).toBeGreaterThan(0);
    expect(wideTables(page)).toEqual([]);
  });

  it.each([["test", "Test report"], ["imported", "Imported"]])("says when it's %s", async (origin, label) => {
    published({ origin });
    expect((await open()).words()).toContain(label);
  });

  it("is read as the logged-in admin, so the database checks too", async () => {
    published();
    expect((await open()).words()).toContain("Three in four picked.");
    expect(database.callsOf("agent_read_report").map(({ args }) => args.p_reveal_date)).toContain(REVEAL_DATE);
    expect(database.dataCalls.filter(({ by }) => by === "server")).toEqual([]);
  });
});

describe("what isn't there", () => {
  it("shows “–” for a figure with nothing to measure or to compare with", async () => {
    const figures = someFigures({ mixes: [] });
    const nothing = { now: null, before: null };
    figures.headline = { ...figures.headline, picked: { now: { count: 45, outOf: 60 }, before: null }, pickedAgain: nothing, dailyActive: nothing };
    published({ figures });
    const words = (await open()).words();
    expect(words).toContain("754");
    expect(words.split("–").length - 1).toBeGreaterThanOrEqual(2);
    expect(words).not.toMatch(/NaN|\bnull\b|undefined|Infinity/);
  });

  it("says there was nothing to follow up, in the first report", async () => {
    published({ words: { ...WORDS, follow_ups: [] } });
    const words = (await open()).words();
    expect(words).toContain("Three in four picked.");
    expect(words).toMatch(/nothing to follow up|no (past|earlier|previous) recommendations|first report/i);
  });

  it.each([
    ["a date with no report", "2026-01-04"],
    ["an address that isn't a date", "nonsense"],
  ])("has a sensible message for %s", async (_what, date) => {
    published();
    const words = (await open(date)).words();
    expect(words).toMatch(/no report|can[’']t be found|isn[’']t (a|one)|doesn[’']t exist/i);
    expect(words).not.toMatch(/Three in four|22P02|22007|undefined/);
  });

  it.each<[string, object, RegExp]>([
    ["one still being written", { status: "writing" }, /being written|writing/i],
    ["one that failed", { status: "failed", problem: "Claude was busy." }, /fail|couldn[’']t be written/i],
  ])("has a sensible message for %s", async (_what, changes, message) => {
    published({ words: null, figures: null, published_at: null, ...changes });
    const words = (await open()).words();
    expect(words).toMatch(message);
    expect(words).not.toMatch(/\bnull\b|undefined|NaN/);
  });
});

describe("marking a recommendation", () => {
  it.each([["Done", /^(mark (as |it )?)?done/i, "done"], ["Dropped", /^(mark (as |it )?)?drop/i, "dropped"]] as const)("can be %s, with a note", async (_label, button, status) => {
    published();
    const { id } = recommend();
    const screen = await open();
    await mark(screen, button, "Shipped on Tuesday", () => actions.markRecommendation.mock.calls.length > 0);
    await finished();
    expect(actions.markRecommendation.mock.calls).toEqual([[id, status, "Shipped on Tuesday"]]);
  });

  it("can be undone: Open again", async () => {
    published();
    const { id } = recommend({ status: "done", decided_by: ME, decided_at: "2027-01-04T05:00:00.000Z" });
    const screen = await open();
    const buttons = screen.labels(/open/i);
    expect(buttons).toHaveLength(1);
    await screen.press(/open/i);
    await finished();
    if (actions.markRecommendation.mock.calls.length === 0) await screen.press(/^(save|confirm)/i);
    await finished();
    expect(actions.markRecommendation.mock.calls.map(([given, status]) => [given, status])).toEqual([[id, "open"]]);
  });

  it("says not to type people's names in the note", async () => {
    published();
    recommend();
    const screen = await open();
    if (all(screen.page(), "textarea").length === 0) {
      expect(screen.labels(/done/i).length).toBeGreaterThan(0);
      await screen.press(/done/i);
    }
    expect(all(screen.page(), "textarea")).toHaveLength(1);
    expect(screen.html()).toMatch(/names/i);
  });

  it("says why when it couldn't be saved", async () => {
    actions.markRecommendation.mockResolvedValue({ error: "That couldn’t be saved." });
    published();
    recommend();
    const screen = await open();
    await mark(screen, /^(mark (as |it )?)?done/i, "Shipped", () => actions.markRecommendation.mock.calls.length > 0);
    await finished();
    expect(screen.words()).toContain("That couldn’t be saved.");
  });

  it("shows its status and note, and who marked it and when", async () => {
    published();
    recommend({ status: "done", note: "Shipped on Tuesday", decided_by: OTHER, decided_at: "2027-01-04T05:00:00.000Z" });
    const words = (await open()).words();
    for (const part of ["Done", "Shipped on Tuesday", "Otto Other"]) expect(words).toContain(part);
    expect(words).toMatch(/\b4 Jan|2027-01-04|today/i);
  });

  it("shows “Someone” once whoever marked it has gone", async () => {
    published();
    recommend({ status: "done", note: "Shipped on Tuesday", decided_by: null, decided_at: "2027-01-04T05:00:00.000Z" });
    const words = (await open()).words();
    expect(words).toContain("Shipped on Tuesday");
    expect(words).toContain("Someone");
  });
});

it("opens only for an admin, and loads nothing for anyone else", async () => {
  published();
  expect((await open()).words()).toContain("Three in four picked.");
  const before = database.dataCalls.length;
  database.notAnAdmin();
  await expect(open()).rejects.toThrow("notFound");
  signOut();
  await expect(open(LAST_REVEAL_DATE)).rejects.toThrow("Redirected to /login");
  expect(database.dataCalls).toHaveLength(before);
});
