// The admin Overview's "Submission rate per week" chart (src/app/admin/page.tsx):
// one column per revealed Sunday reveal in the chosen period, the share of
// accounts (as they were at that reveal) who picked a song, with "N of M" in
// the tooltip. It sits where "Playbacks per day" was, right after "Daily
// active users", and the other charts follow it.
//
// loadOverview is swapped for a stand-in giving set figures, the admin check
// lets everyone in, and the charts are swapped for markers showing what they
// were given (Recharts needs a browser).
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
  DailyLineChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  ColumnChart: ({
    title,
    categories,
    values,
    unit,
  }: {
    title: string;
    categories: { key: string; label: string; notes?: { name: string; value: string }[] }[];
    values: Record<string, Record<string, number | null>>;
    unit?: string;
  }) =>
    createElement("div", {
      "data-test-chart": title,
      "data-test-unit": unit,
      "data-test-columns": JSON.stringify(
        categories.map((category) => [category.label, values[category.key]?.rate ?? null, category.notes?.map((note) => `${note.value} ${note.name}`)]),
      ),
    }),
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
  it("sits right after Daily active users, where Playbacks per day was, with the other charts after it", async () => {
    loadOverview.mockResolvedValue(overview([]));
    const markup = await renderPage();
    const order = [...markup.matchAll(/data-test-chart="([^"]*)"/g)].map((found) => found[1]);
    expect(order.slice(0, 3)).toEqual(["Daily active users", "Submission rate per week", "Playbacks per day"]);
  });

  it("has one column per revealed week, as a percentage of the accounts at that reveal, with N of M", async () => {
    loadOverview.mockResolvedValue(
      overview([
        { revealAt: REVEALS[0], eligible: 3, picked: 3 },
        { revealAt: REVEALS[1], eligible: 6, picked: 4 },
        { revealAt: REVEALS[2], eligible: 8, picked: 2 },
      ]),
    );
    const markup = await renderPage();
    expect(attribute(markup, "Submission rate per week", "data-test-unit")).toBe("%");
    expect(JSON.parse(attribute(markup, "Submission rate per week", "data-test-columns") ?? "null")).toEqual([
      ["29 Nov", 100, ["3 of 3 picked"]],
      ["6 Dec", 67, ["4 of 6 picked"]],
      ["13 Dec", 25, ["2 of 8 picked"]],
    ]);
  });
});
