// The list of weekly reports (src/app/admin/agents/reports/page.tsx), and when
// it offers "Write it now" and "Try again".
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./pretend-claude";
import { resetHooks } from "../posts/hooks-kit";
import { signOut } from "../support/user";
import { browser, finished, hrefs, inLayout, linkTo, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";
import { withDate } from "./report-screen";
import { goodWords, reports } from "./report-store";
import { brisbane, LAST_REVEAL_DATE, NOW, REVEAL_DATE } from "./report-world";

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
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => "/admin/agents/reports", useSearchParams: () => new URLSearchParams() }));

const { default: ReportsPage } = await import("@/app/admin/agents/reports/page");
const open = async () => {
  resetHooks();
  return openScreen(await inLayout(await withDate(ReportsPage)));
};
const addressOf = (date: string) => `/admin/agents/reports/${date}`;
const WRITE = /write it now/i;
const AGAIN = /try again/i;
const unfinished = { reveal_date: REVEAL_DATE, words: null, figures: null, published_at: null } as const;

beforeEach(() => {
  watchLogs();
  browser.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  reports.reset();
  actions.writeReportNow.mockResolvedValue({});
  return () => void vi.useRealTimers();
});

describe("the list", () => {
  it("has every report, newest first, with its headline, each opening its page", async () => {
    reports.add({ reveal_date: "2026-12-20", words: goodWords({ headline: "The mix took off." }) });
    reports.add({ reveal_date: REVEAL_DATE, words: goodWords({ headline: "Three in four picked." }) });
    reports.add({ reveal_date: LAST_REVEAL_DATE, words: goodWords({ headline: "A quiet Christmas." }) });
    const screen = await open();
    expect(screen.words()).toMatch(/Three in four picked\.[\s\S]*A quiet Christmas\.[\s\S]*The mix took off\./);
    const page = screen.page();
    expect([...new Set(hrefs(page).filter((href) => href.startsWith(addressOf(""))))]).toEqual([REVEAL_DATE, LAST_REVEAL_DATE, "2026-12-20"].map(addressOf));
    expect(linkTo(page, addressOf(REVEAL_DATE)).join(" ")).toContain("Three in four picked.");
    expect(database.dataCalls.filter(({ by }) => by === "server")).toEqual([]);
  });

  it("says so when there aren't any", async () => {
    expect((await open()).words()).toMatch(/\bno reports\b|reports? yet/i);
  });

  it("says when one is being written, and when one failed, with why", async () => {
    reports.add({ ...unfinished, status: "writing", run: "20000000-0000-4000-8000-aaaaaaaaaaaa", since: NOW });
    expect((await open()).words()).toMatch(/being written|writing/i);
    reports.all = [];
    reports.add({ ...unfinished, status: "failed", problem: "This month’s money is used up." });
    const words = (await open()).words();
    expect(words).toMatch(/fail|couldn[’']t be written/i);
    expect(words).toContain("This month’s money is used up.");
    expect(words).not.toMatch(/\bnull\b|undefined/);
  });

  it("marks a test report and an imported one", async () => {
    reports.add({ reveal_date: REVEAL_DATE, origin: "test" });
    reports.add({ origin: "imported" });
    expect((await open()).words()).toMatch(/Test report[\s\S]*Imported/);
  });
});

describe("Write it now", () => {
  it("is offered once the reveal is 24 hours old and has no report, and writes it", async () => {
    reports.add();
    const screen = await open();
    expect(screen.labels(AGAIN)).toEqual([]);
    await screen.press(WRITE);
    await finished();
    expect(actions.writeReportNow).toHaveBeenCalledTimes(1);
  });

  it("isn't offered before then, or once there's a report", async () => {
    expect((await open()).labels(WRITE)).toHaveLength(1);
    vi.setSystemTime(brisbane("2027-01-04T12:30"));
    expect((await open()).labels(WRITE)).toEqual([]);
    vi.setSystemTime(NOW);
    reports.add({ reveal_date: REVEAL_DATE });
    const screen = await open();
    expect([...screen.labels(WRITE), ...screen.labels(AGAIN)]).toEqual([]);
  });

  it("isn't offered while it's being written", async () => {
    expect((await open()).labels(WRITE)).toHaveLength(1);
    reports.add({ ...unfinished, status: "writing", run: "20000000-0000-4000-8000-aaaaaaaaaaaa", since: NOW });
    const screen = await open();
    expect([...screen.labels(WRITE), ...screen.labels(AGAIN)]).toEqual([]);
  });

  it("is Try again when it failed", async () => {
    reports.add({ ...unfinished, status: "failed", problem: "Claude was busy." });
    const screen = await open();
    expect(screen.labels(WRITE)).toEqual([]);
    await screen.press(AGAIN);
    await finished();
    expect(actions.writeReportNow).toHaveBeenCalledTimes(1);
  });

  it("says why when it couldn't be", async () => {
    actions.writeReportNow.mockResolvedValue({ error: "It’s being written already." });
    const screen = await open();
    await screen.press(WRITE);
    await finished();
    expect(screen.words()).toContain("It’s being written already.");
  });
});

it("opens only for an admin, and loads nothing for anyone else", async () => {
  reports.add();
  expect((await open()).words()).toContain("Last week was quiet.");
  const before = database.dataCalls.length;
  database.notAnAdmin();
  await expect(open()).rejects.toThrow("notFound");
  signOut();
  await expect(open()).rejects.toThrow("Redirected to /login");
  expect(database.dataCalls).toHaveLength(before);
});
