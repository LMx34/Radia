// The admin Overview's "Submission rate per week" chart (src/app/admin/page.tsx):
// for each revealed Sunday reveal in the chosen period, how many people picked
// (the columns) and the share of the accounts that existed at that reveal (the
// line). It sits right after "Daily active users", with the three retention
// charts after it, then the other charts.
//
// loadOverview is swapped for a stand-in giving set figures, the admin check
// lets everyone in, and the charts are swapped for markers showing what they
// were given (Recharts needs a browser). The retention charts' own figures are
// in retention-page.test.ts.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WeeklyRatePoint } from "@/features/admin/charts";
import type { Overview } from "@/features/admin/data";

const loadOverview = vi.hoisted(() => vi.fn());
vi.mock("@/features/admin/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/admin/data")>()),
  loadOverview,
}));
vi.mock("@/features/admin/access", () => ({
  requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
}));
vi.mock("@/features/admin/charts", () => ({
  ColumnChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  DailyLineChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  WeeklyRateChart: ({ title, weeks }: { title: string; weeks: WeeklyRatePoint[] }) =>
    createElement("div", { "data-test-chart": title, "data-test-weeks": JSON.stringify(weeks) }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");

// Sunday 1pm Brisbane is 03:00 UTC.
const REVEALS = ["2026-11-29", "2026-12-06", "2026-12-13"].map((day) => Date.parse(`${day}T03:00:00.000Z`));

function overview(weeklyPicks: Overview["weeklyPicks"]): Overview {
  const days = [{ day: "2026-12-14", value: 1 }];
  return {
    totals: { totalUsers: 4, newUsers7d: 1, newUsersPrevious7d: 1, newUsers30d: 2, running: [4] },
    activity: days.map(({ day }) => ({ day, activeUsers: 1, visits: 1 })),
    thisWeek: { eligible: 4, picked: 1, revealAt: Date.parse("2026-12-20T03:00:00.000Z") },
    lastWeek: { eligible: 4, picked: 2, revealAt: REVEALS[2] },
    pickHistory: [{ revealAt: REVEALS[2], percent: 50 }],
    weeklyPicks,
    latency: { overall: "no-data", actions: [] },
    gifComments: { daily: [], lastWeek: 0, total: 0 },
    playbacks: { daily: days.map(({ day }) => ({ day, plays: 1 })), thisMonth: 1, lastMonth: 1 },
    spotifyOpens: { daily: [], thisMonth: 0, lastMonth: 0 },
    suggestionFriends: { daily: [], totalRequests: 0, totalAccepted: 0 },
    churn: { revealAt: 0, everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 },
  };
}

async function renderPage(): Promise<string> {
  const stream = await renderToReadableStream(createElement(AdminOverviewPage as never, { searchParams: Promise.resolve({}) } as never));
  await stream.allReady;
  return new Response(stream).text();
}

const attribute = (markup: string, chart: string, name: string) => {
  const tag = markup.match(new RegExp(`<div data-test-chart="${chart}"[^>]*>`))?.[0] ?? "";
  const value = tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];
  return value === undefined ? undefined : value.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
};

beforeEach(() => {
  loadOverview.mockReset();
});

describe("the Overview's submission rate per week chart", () => {
  it("comes second, then the three retention charts, Playbacks per day and the rest as they were", async () => {
    loadOverview.mockResolvedValue(overview([]));
    const markup = await renderPage();
    // The golden record charts (from 3 January 2027) are in golden-records-page.test.ts.
    const order = [...markup.matchAll(/data-test-chart="([^"]*)"/g)].map((found) => found[1]).filter((title) => !title.startsWith("Golden record"));
    expect(order).toEqual([
      "Daily active users",
      "Submission rate per week",
      "Last week’s pickers who picked again",
      "New accounts that picked in their first reveal",
      "Reveal open rate",
      "Playbacks per day",
      "Spotify opens per day",
      "Friends via suggestions per day",
      "GIF comments per day",
    ]);
  });

  it("gives each revealed week the people who picked, the accounts at that reveal and the whole-number percentage", async () => {
    loadOverview.mockResolvedValue(
      overview([
        { revealAt: REVEALS[0], eligible: 3, picked: 3 },
        { revealAt: REVEALS[1], eligible: 6, picked: 4 },
        { revealAt: REVEALS[2], eligible: 8, picked: 2 },
      ]),
    );
    const markup = await renderPage();
    expect(JSON.parse(attribute(markup, "Submission rate per week", "data-test-weeks") ?? "null")).toEqual([
      { key: String(REVEALS[0]), label: "29 Nov", count: 3, outOf: 3, percent: 100 },
      { key: String(REVEALS[1]), label: "6 Dec", count: 4, outOf: 6, percent: 67 },
      { key: String(REVEALS[2]), label: "13 Dec", count: 2, outOf: 8, percent: 25 },
    ]);
  });
});
