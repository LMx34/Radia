// The admin Overview's retention charts and cohort table (src/app/admin/page.tsx):
// "Last week’s pickers who picked again", "New accounts that picked in their
// first reveal" and "Reveal open rate" (each a WeeklyRateChart), then a
// "Picks by join week" panel between the charts and "Latency · last 7 days".
// If their figures fail to load, one message takes their place and the rest
// of the Overview still shows.
//
// loadOverview, loadRetention and loadUsageHeatmap are swapped for stand-ins
// giving set figures, the admin check lets everyone in, and the charts are swapped for
// markers showing what they were given (Recharts needs a browser).
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WeeklyRatePoint } from "@/features/admin/charts";
import type { Overview, Retention, UsageHeatmap } from "@/features/admin/data";
import { sections, textOf } from "./markup";

const loadOverview = vi.hoisted(() => vi.fn());
const loadRetention = vi.hoisted(() => vi.fn());
const loadUsageHeatmap = vi.hoisted(() => vi.fn());
vi.mock("@/features/admin/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/admin/data")>()),
  loadOverview,
  loadRetention,
  loadUsageHeatmap,
}));
vi.mock("@/features/admin/access", () => ({
  requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
}));
vi.mock("@/features/admin/charts", () => ({
  ColumnChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  DailyLineChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  WeeklyRateChart: (props: { title: string }) =>
    createElement("div", { "data-test-chart": props.title, "data-test-props": JSON.stringify(props) }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");

const SUBMISSION = "Submission rate per week";
const AGAIN = "Last week’s pickers who picked again";
const FIRST = "New accounts that picked in their first reveal";
const OPENS = "Reveal open rate";
const COHORTS = "Picks by join week";
const LATENCY = "Latency · last 7 days";
const FAILED = "Couldn’t load the retention figures. Please try again.";

// Sunday 1pm Brisbane is 03:00 UTC.
const [NOV_29, DEC_6, DEC_13] = ["2026-11-29", "2026-12-06", "2026-12-13"].map((day) => Date.parse(`${day}T03:00:00.000Z`));

const OVERVIEW: Overview = {
  totals: { totalUsers: 4, newUsers7d: 1, newUsersPrevious7d: 1, newUsers30d: 2, running: [4] },
  activity: [{ day: "2026-12-14", activeUsers: 1, visits: 1 }],
  thisWeek: { eligible: 4, picked: 1, revealAt: Date.parse("2026-12-20T03:00:00.000Z") },
  lastWeek: { eligible: 4, picked: 2, revealAt: DEC_13 },
  pickHistory: [{ revealAt: DEC_13, percent: 50 }],
  weeklyPicks: [{ revealAt: DEC_13, eligible: 4, picked: 2 }],
  latency: { overall: "no-data", actions: [] },
  gifComments: { daily: [], lastWeek: 0, total: 0 },
  playbacks: { daily: [], thisMonth: 1, lastMonth: 1 },
  spotifyOpens: { daily: [], thisMonth: 0, lastMonth: 0 },
  suggestionFriends: { daily: [], totalRequests: 0, totalAccepted: 0 },
  churn: { revealAt: 0, everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 },
};

const RETENTION: Retention = {
  pickedAgain: [
    { revealAt: NOV_29, count: 2, outOf: 3 },
    { revealAt: DEC_6, count: 0, outOf: 0 },
    { revealAt: DEC_13, count: 5, outOf: 8 },
  ],
  firstPicks: [
    { revealAt: DEC_6, count: 0, outOf: 4 },
    { revealAt: DEC_13, count: 1, outOf: 6 },
  ],
  revealOpens: [{ revealAt: DEC_13, count: 7, outOf: 9 }],
  opensTrackedSince: Date.parse("2026-12-10T20:00:00.000Z"), // 6am on 11 December in Brisbane
  cohorts: [
    { firstRevealAt: DEC_13, accounts: 6, picked: [1] },
    { firstRevealAt: DEC_6, accounts: 4, picked: [0, 3] },
  ],
};

const EMPTY: Retention = { pickedAgain: [], firstPicks: [], revealOpens: [], opensTrackedSince: RETENTION.opensTrackedSince, cohorts: [] };

const ONE_A_DAY = Array.from({ length: 24 }, () => [1, 0, 0, 0, 0, 0, 0]);
const HEATMAP: UsageHeatmap = { visits: ONE_A_DAY, picks: ONE_A_DAY, mix: ONE_A_DAY, visitsSince: "2026-12-02" };

async function renderPage(range?: string): Promise<string> {
  const searchParams = Promise.resolve(range === undefined ? {} : { range });
  const stream = await renderToReadableStream(createElement(AdminOverviewPage as never, { searchParams } as never));
  await stream.allReady;
  return new Response(stream).text();
}

type ChartProps = { title: string; countLabel: string; rateLabel: string; weeks: WeeklyRatePoint[]; emptyText: string };

// What the WeeklyRateChart with this title was given, or undefined.
function chart(markup: string, title: string): ChartProps | undefined {
  const found = [...markup.matchAll(/data-test-props="([^"]*)"/g)].map(
    ([, value]) => JSON.parse(value.replace(/&quot;/g, '"').replace(/&amp;/g, "&")) as ChartProps,
  );
  return found.find((props) => props.title === title);
}

const headings = (markup: string) => [...markup.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map(([, title]) => textOf(title));
// The words of the panel with this title, or "".
const panel = (markup: string, title: string) => sections(markup).find((words) => words.startsWith(title)) ?? "";

beforeEach(() => {
  loadOverview.mockReset();
  loadRetention.mockReset();
  loadUsageHeatmap.mockReset();
  loadOverview.mockResolvedValue(OVERVIEW);
  loadRetention.mockResolvedValue(RETENTION);
  loadUsageHeatmap.mockResolvedValue(HEATMAP);
});

describe("the Overview's retention charts", () => {
  it("shows how many of the week before's pickers picked again, with a gap for a week with nobody to measure", async () => {
    expect(chart(await renderPage(), AGAIN)?.weeks).toEqual([
      { key: String(NOV_29), label: "29 Nov", count: 2, outOf: 3, percent: 67 },
      { key: String(DEC_6), label: "6 Dec", count: 0, outOf: 0, percent: null },
      { key: String(DEC_13), label: "13 Dec", count: 5, outOf: 8, percent: 63 },
    ]);
  });

  it("shows how many new accounts picked in their first reveal, 0% when none of them did", async () => {
    expect(chart(await renderPage(), FIRST)?.weeks).toEqual([
      { key: String(DEC_6), label: "6 Dec", count: 0, outOf: 4, percent: 0 },
      { key: String(DEC_13), label: "13 Dec", count: 1, outOf: 6, percent: 17 },
    ]);
  });

  it("shows how many pickers opened the reveal", async () => {
    expect(chart(await renderPage(), OPENS)?.weeks).toEqual([{ key: String(DEC_13), label: "13 Dec", count: 7, outOf: 9, percent: 78 }]);
  });

  it("titles each chart's panel the same as the chart, and names its columns and its line", async () => {
    const markup = await renderPage();
    for (const title of [SUBMISSION, AGAIN, FIRST, OPENS]) {
      expect(headings(markup)).toContain(title);
      const props = chart(markup, title);
      expect(props?.countLabel ?? "", `${title}: the columns' name`).toMatch(/\w/);
      expect(props?.rateLabel ?? "", `${title}: the line's name`).toMatch(/\w/);
      expect(props?.rateLabel).not.toBe(props?.countLabel);
    }
  });

  it("says in the open rate's subtitle that tracking began with the first reveal after the day it started, in Brisbane", async () => {
    expect(panel(await renderPage(), OPENS)).toMatch(/first reveal after\D*11 Dec/i);
  });

  it("gives each chart its own empty text, 'No fully tracked reveals yet' for the open rate", async () => {
    loadRetention.mockResolvedValue(EMPTY);
    const markup = await renderPage();
    expect(chart(markup, OPENS)).toMatchObject({ weeks: [], emptyText: "No fully tracked reveals yet" });
    expect(chart(markup, AGAIN)?.emptyText ?? "").toMatch(/\w+ \w+/);
    expect(chart(markup, FIRST)?.emptyText ?? "").toMatch(/\w+ \w+/);
  });

  it.each([
    [undefined, "30"],
    ["90", "90"],
    ["all", "all"],
  ])("asks for the slicer's period (range=%s)", async (range, expected) => {
    await renderPage(range);
    expect(loadRetention.mock.calls).toEqual([[expected]]);
  });
});

describe("the Overview's cohort table", () => {
  it("sits in a 'Picks by join week' panel straight after when people use Radia and straight before Latency", async () => {
    const titles = headings(await renderPage());
    const place = titles.indexOf(COHORTS);
    expect(titles.slice(place - 1, place + 2)).toEqual(["When people use Radia", COHORTS, LATENCY]);
  });

  it("shows the join weeks loaded, each with its accounts and shares", async () => {
    const words = panel(await renderPage(), COHORTS);
    expect(words).toMatch(/13 Dec 6 17%/);
    expect(words).toMatch(/6 Dec 4 0% 75%/);
  });

  it.each(["30", "90", "all"])("says it covers the latest 26 join weeks, whatever the slicer says (range=%s)", async (range) => {
    expect(panel(await renderPage(range), COHORTS)).toMatch(/\b26\b/);
  });

  it("says 'No join weeks yet' when there are none", async () => {
    loadRetention.mockResolvedValue(EMPTY);
    expect(panel(await renderPage(), COHORTS)).toContain("No join weeks yet");
  });
});

describe("the Overview when the retention figures don't load", () => {
  it("shows one message in place of the three charts and the table", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    loadRetention.mockRejectedValue(new Error("down"));
    const markup = await renderPage();
    expect(textOf(markup).split(FAILED)).toHaveLength(2);
    for (const title of [AGAIN, FIRST, OPENS]) expect(chart(markup, title)).toBeUndefined();
    for (const title of [AGAIN, FIRST, OPENS, COHORTS]) expect(headings(markup)).not.toContain(title);
  });

  it("still shows the rest of the Overview around the message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    loadRetention.mockRejectedValue(new Error("down"));
    const markup = await renderPage();
    expect(textOf(markup)).toContain(FAILED);
    for (const title of ["Total users", "Churned", "Daily active users", SUBMISSION, "Playbacks per day", "GIF comments per day", LATENCY]) {
      expect(headings(markup)).toContain(title);
    }
  });
});
