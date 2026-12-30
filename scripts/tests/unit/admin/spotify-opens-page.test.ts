// The admin Overview's Spotify opens (src/app/admin/page.tsx): a "Spotify
// opens · last 7 days" card (the last 7 complete Brisbane days, to yesterday,
// against the 7 days before, with "N this month · N in all of last month" and
// a small trend of opens per day over the chosen period, as the Playbacks
// card does), and a "Spotify opens per day" chart over the chosen 30 days /
// 90 days / All, with the period's total in its subtitle.
//
// loadOverview is swapped for a stand-in giving set figures, the admin check
// lets everyone in, and the line chart is swapped for a marker showing what
// it was given (Recharts needs a browser).
import { createElement, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/features/admin/data";
import { Sparkline } from "@/features/admin/ui";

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
  DailyLineChart: ({ title, emptyText, days }: { title: string; emptyText: string; days: { day: string; value: number }[] }) =>
    createElement("div", {
      "data-test-chart": title,
      "data-test-empty": emptyText,
      "data-test-days": JSON.stringify(days.map((day) => [day.day, day.value])),
    }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");

const days = (values: number[]) =>
  values.map((value, index) => ({ day: `2027-01-${String(index + 1).padStart(2, "0")}`, value }));

// 16 days: one before both windows, the 7 days before last week (16 opens),
// the last 7 complete days (23 opens), then today so far (9, left out of the card).
const OPENS = [2, 1, 3, 2, 4, 0, 5, 1, 6, 2, 3, 0, 4, 5, 3, 9];
const OPENS_TOTAL = 50;

function overview(spotifyOpens: Overview["spotifyOpens"]): Overview {
  const plays = days(OPENS.map(() => 1)).map(({ day, value }) => ({ day, plays: value }));
  return {
    totals: { totalUsers: 4, newUsers7d: 1, newUsersPrevious7d: 1, newUsers30d: 2, running: plays.map(() => 4) },
    activity: plays.map(({ day }) => ({ day, activeUsers: 1, visits: 1 })),
    thisWeek: { eligible: 4, picked: 1, revealAt: Date.parse("2027-01-17T03:00:00.000Z") },
    lastWeek: { eligible: 4, picked: 2, revealAt: Date.parse("2027-01-10T03:00:00.000Z") },
    pickHistory: [{ revealAt: Date.parse("2027-01-10T03:00:00.000Z"), percent: 50 }],
    weeklyPicks: [{ revealAt: Date.parse("2027-01-10T03:00:00.000Z"), eligible: 8, picked: 4 }],
    latency: { overall: "no-data", actions: [] },
    gifComments: { daily: [], lastWeek: 0, total: 0 },
    playbacks: { daily: plays, thisMonth: 1, lastMonth: 1 },
    spotifyOpens,
    suggestionFriends: { daily: plays.map(({ day }) => ({ day, requests: 0, accepted: 0 })), totalRequests: 0, totalAccepted: 0 },
    churn: { revealAt: 0, everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 },
  };
}

const WITH_OPENS = overview({
  daily: days(OPENS).map(({ day, value }) => ({ day, opens: value })),
  thisMonth: 37,
  lastMonth: 412,
});

const NO_OPENS = overview({
  daily: days(OPENS.map(() => 0)).map(({ day, value }) => ({ day, opens: value })),
  thisMonth: 0,
  lastMonth: 0,
});

async function renderPage(range?: string): Promise<string> {
  const searchParams = Promise.resolve(range === undefined ? {} : { range });
  const stream = await renderToReadableStream(createElement(AdminOverviewPage as never, { searchParams } as never));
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

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();

// The sparkline's line for some values, as the page's cards draw it.
function sparklinePath(values: number[]): string {
  const markup = renderToStaticMarkup(createElement(Sparkline, { values, label: "x" }));
  const path = markup.match(/<path d="([^"]*)" fill="none"/);
  if (!path) throw new Error("Test set-up: no line in the sparkline.");
  return path[1];
}

beforeEach(() => {
  loadOverview.mockReset();
});

describe("the Overview's Spotify opens card", () => {
  it("is titled 'Spotify opens · last 7 days' and shows the last 7 complete days' total", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    expect(card).not.toBe("");
    // 23: the 7 days to yesterday, leaving out today's 9 so far.
    expect(textOf(card)).toMatch(/\b23\b/);
    expect(textOf(card)).toContain("to yesterday");
  });

  it("shows the change against the 7 days before", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    // 23 against 16: up 7.
    expect(textOf(card)).toContain("▲ 7");
  });

  it("shows a fall against the 7 days before as ▼", async () => {
    const falling = [0, 6, 2, 3, 0, 4, 5, 3, 1, 3, 2, 4, 0, 5, 1, 0];
    loadOverview.mockResolvedValue(
      overview({ daily: days(falling).map(({ day, value }) => ({ day, opens: value })), thisMonth: 3, lastMonth: 5 }),
    );
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    // 16 against 23: down 7.
    expect(textOf(card)).toMatch(/\b16\b/);
    expect(textOf(card)).toContain("▼ 7");
  });

  it("says 'N this month · N in all of last month'", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    expect(textOf(card)).toContain("37 this month · 412 in all of last month");
  });

  it("draws a small trend of opens per day over the chosen period", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    expect(card).toContain(`d="${sparklinePath(OPENS)}"`);
  });

  it("shows 0, and 0 for both months, when there are no Spotify opens yet", async () => {
    loadOverview.mockResolvedValue(NO_OPENS);
    const card = sectionTitled(await renderPage(), "Spotify opens · last 7 days");
    expect(card).not.toBe("");
    expect(textOf(card)).toMatch(/^Spotify opens · last 7 days 0\b/);
    expect(textOf(card)).toContain("0 this month · 0 in all of last month");
  });
});

describe("the Overview's Spotify opens per day chart", () => {
  it("is titled 'Spotify opens per day' and charts the opens for each day of the period, zeros included", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const panel = sectionTitled(await renderPage(), "Spotify opens per day");
    expect(panel).not.toBe("");
    const chart = panel.match(/data-test-days="([^"]*)"/);
    expect(chart).not.toBeNull();
    expect(JSON.parse(chart![1].replace(/&quot;/g, '"'))).toEqual(days(OPENS).map(({ day, value }) => [day, value]));
  });

  it("gives the total over the period in its subtitle", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    const panel = sectionTitled(await renderPage(), "Spotify opens per day");
    const subtitle = panel.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    expect(subtitle).not.toBeNull();
    expect(textOf(subtitle![1])).toMatch(new RegExp(`\\b${OPENS_TOTAL}\\b`));
  });

  it("says 'No Spotify opens recorded yet' when it has nothing to show, and charts zeros", async () => {
    loadOverview.mockResolvedValue(NO_OPENS);
    const panel = sectionTitled(await renderPage(), "Spotify opens per day");
    expect(panel).toContain('data-test-empty="No Spotify opens recorded yet"');
    const chart = panel.match(/data-test-days="([^"]*)"/);
    expect(chart).not.toBeNull();
    expect(JSON.parse(chart![1].replace(/&quot;/g, '"'))).toEqual(days(OPENS).map(({ day }) => [day, 0]));
    const subtitle = panel.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    expect(textOf(subtitle![1])).toMatch(/\b0\b/);
  });

  it("follows the period chosen with the 30 days / 90 days / All links", async () => {
    loadOverview.mockResolvedValue(WITH_OPENS);
    for (const [range, expected] of [
      [undefined, "30"],
      ["90", "90"],
      ["all", "all"],
    ] as const) {
      loadOverview.mockClear();
      const panel = sectionTitled(await renderPage(range), "Spotify opens per day");
      expect(panel, `range ${range}`).not.toBe("");
      expect(loadOverview.mock.calls, `range ${range}`).toEqual([[expected]]);
    }
  });
});
