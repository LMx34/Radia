// The admin Overview's "Churned" card (src/app/admin/page.tsx): the churned
// count "of <ever picked>", the change against a week ago (fewer churned is
// better: ▲ worse, ▼ better, or No change), "vs a week ago (<count>)", and
// "<at risk> at risk · <active> active · <came back> came back · <watchers>
// still visiting". When nobody has ever picked, the value is "–" and there's
// no change.
//
// loadOverview is swapped for a stand-in giving set figures, the admin check
// lets everyone in, and the charts are swapped for markers (Recharts needs a
// browser).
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
  ColumnChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  WeeklyRateChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
  DailyLineChart: ({ title }: { title: string }) => createElement("div", { "data-test-chart": title }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");

const LATEST_REVEAL = Date.parse("2027-01-10T03:00:00.000Z");

function overview(churn: Overview["churn"]): Overview {
  const days = ["2027-01-11", "2027-01-12"];
  return {
    totals: { totalUsers: 14, newUsers7d: 1, newUsersPrevious7d: 1, newUsers30d: 2, running: days.map(() => 14) },
    activity: days.map((day) => ({ day, activeUsers: 1, visits: 1 })),
    thisWeek: { eligible: 14, picked: 1, revealAt: Date.parse("2027-01-17T03:00:00.000Z") },
    lastWeek: { eligible: 14, picked: 2, revealAt: LATEST_REVEAL },
    pickHistory: [{ revealAt: LATEST_REVEAL, percent: 14 }],
    weeklyPicks: [{ revealAt: LATEST_REVEAL, eligible: 14, picked: 2 }],
    latency: { overall: "no-data", actions: [] },
    gifComments: { daily: [], lastWeek: 0, total: 0 },
    playbacks: { daily: days.map((day) => ({ day, plays: 1 })), thisMonth: 1, lastMonth: 1 },
    spotifyOpens: { daily: days.map((day) => ({ day, opens: 1 })), thisMonth: 1, lastMonth: 1 },
    suggestionFriends: { daily: days.map((day) => ({ day, requests: 0, accepted: 0 })), totalRequests: 0, totalAccepted: 0 },
    churn,
  };
}

const churnOf = (changes: Partial<Overview["churn"]>): Overview["churn"] => ({
  revealAt: LATEST_REVEAL,
  everPicked: 12,
  active: 7,
  atRisk: 2,
  churned: 3,
  cameBack: 1,
  watchers: 2,
  churnedWeekAgo: 1,
  ...changes,
});

async function renderPage(): Promise<string> {
  const stream = await renderToReadableStream(createElement(AdminOverviewPage as never, { searchParams: Promise.resolve({}) } as never));
  await stream.allReady;
  return new Response(stream).text();
}

// The <section> (a KPI card or a panel) whose <h2> is exactly `title`, or "".
function sectionTitled(markup: string, title: string): string {
  const heading = markup.search(new RegExp(`<h2[^>]*>${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h2>`));
  if (heading === -1) return "";
  const start = markup.lastIndexOf("<section", heading);
  const tags = /<(\/?)section[\s>]/g;
  tags.lastIndex = start;
  let depth = 0;
  for (let found = tags.exec(markup); found; found = tags.exec(markup)) {
    depth += found[1] === "/" ? -1 : 1;
    if (depth === 0) return markup.slice(start, found.index + "</section>".length);
  }
  return markup.slice(start);
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// The class of the element whose own text is exactly `text`, or "".
function classOfText(html: string, text: string): string {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return html.match(new RegExp(`<[a-z]+[^>]*class="([^"]*)"[^>]*>\\s*${escaped}\\s*<`))?.[1] ?? "";
}

async function churnedCard(churn: Overview["churn"]): Promise<string> {
  loadOverview.mockResolvedValue(overview(churn));
  return sectionTitled(await renderPage(), "Churned");
}

beforeEach(() => {
  loadOverview.mockReset();
});

describe("the Overview's Churned card", () => {
  it("is a card labelled 'Churned' showing the churned count of everyone who has ever picked", async () => {
    const card = await churnedCard(churnOf({}));
    expect(card).not.toBe("");
    expect(textOf(card)).toContain("Churned 3 of 12");
  });

  it("shows more churned than a week ago as ▲ N, for the worse, against 'vs a week ago (N)'", async () => {
    const card = await churnedCard(churnOf({ churned: 3, churnedWeekAgo: 1 }));
    expect(textOf(card)).toContain("▲ 2 vs a week ago (1)");
    expect(classOfText(card, "▲ 2")).toContain("text-admin-down");
  });

  it("shows fewer churned than a week ago as ▼ N, for the better", async () => {
    const card = await churnedCard(churnOf({ churned: 3, churnedWeekAgo: 5 }));
    expect(textOf(card)).toContain("▼ 2 vs a week ago (5)");
    expect(classOfText(card, "▼ 2")).toContain("text-admin-up");
  });

  it("says No change, in neutral, when the churned count is the same as a week ago", async () => {
    const card = await churnedCard(churnOf({ churned: 3, churnedWeekAgo: 3 }));
    expect(textOf(card)).toContain("No change vs a week ago (3)");
    const tone = classOfText(card, "No change");
    expect(tone).toContain("text-admin-text-2");
    expect(tone).not.toContain("text-admin-up");
    expect(tone).not.toContain("text-admin-down");
  });

  it("says how many are at risk, active, came back and still visiting", async () => {
    const card = await churnedCard(churnOf({ atRisk: 2, active: 7, cameBack: 1, watchers: 2 }));
    expect(textOf(card)).toContain("2 at risk · 7 active · 1 came back · 2 still visiting");
  });

  it("shows each figure from its own field", async () => {
    const card = await churnedCard(
      churnOf({ everPicked: 40, churned: 9, churnedWeekAgo: 4, atRisk: 6, active: 21, cameBack: 3, watchers: 5 }),
    );
    expect(textOf(card)).toContain("Churned 9 of 40");
    expect(textOf(card)).toContain("▲ 5 vs a week ago (4)");
    expect(textOf(card)).toContain("6 at risk · 21 active · 3 came back · 5 still visiting");
  });

  it("shows '–' and no change when nobody has ever picked", async () => {
    const card = await churnedCard(
      churnOf({ everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 }),
    );
    expect(card).not.toBe("");
    expect(textOf(card)).toMatch(/^Churned –(\s|$)/);
    expect(textOf(card)).not.toMatch(/▲|▼|No change|vs a week ago/);
  });
});
