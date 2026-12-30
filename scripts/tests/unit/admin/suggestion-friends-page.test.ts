// The admin Overview's friends via suggestions (src/app/admin/page.tsx): a
// "Friends via suggestions · last 7 days" card (suggestion friendships
// accepted in the last 7 complete Brisbane days, to yesterday, against the 7
// days before, with "N requests sent in the same 7 days · N of N accepted all
// time" and a small trend of accepted per day over the chosen period), and a
// "Friends via suggestions per day" chart over the chosen 30 days / 90 days /
// All, with requests sent as a detail and the period's total accepted in its
// subtitle.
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
  DailyLineChart: ({
    title,
    emptyText,
    days,
  }: {
    title: string;
    emptyText: string;
    days: { day: string; value: number; details?: { name: string; value: number }[] }[];
  }) =>
    createElement("div", {
      "data-test-chart": title,
      "data-test-empty": emptyText,
      "data-test-days": JSON.stringify(days.map((day) => [day.day, day.value])),
      "data-test-details": JSON.stringify(days.map((day) => (day.details ?? []).map((detail) => detail.value))),
    }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");

const CARD = "Friends via suggestions · last 7 days";
const CHART = "Friends via suggestions per day";

const dayOf = (index: number) => `2027-01-${String(index + 1).padStart(2, "0")}`;

// 16 days: one before both windows, the 7 days before last week (8 accepted),
// the last 7 complete days (12 accepted, 27 requests sent), then today so far
// (6 accepted, left out of the card).
const ACCEPTED = [2, 1, 0, 2, 1, 0, 3, 1, 2, 3, 1, 0, 2, 3, 1, 6];
const REQUESTS = [3, 2, 2, 1, 3, 0, 4, 2, 5, 4, 3, 2, 6, 3, 4, 7];
const ACCEPTED_TOTAL = 28;

type SuggestionFriends = Overview["suggestionFriends"];

const daily = (accepted: number[], requests: number[]) =>
  accepted.map((value, index) => ({ day: dayOf(index), requests: requests[index], accepted: value }));

function overview(suggestionFriends: SuggestionFriends): Overview {
  const plays = ACCEPTED.map((_, index) => ({ day: dayOf(index), plays: 1 }));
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
    spotifyOpens: { daily: plays.map(({ day }) => ({ day, opens: 1 })), thisMonth: 1, lastMonth: 1 },
    suggestionFriends,
    churn: { revealAt: 0, everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 },
  };
}

const WITH_FRIENDS = overview({ daily: daily(ACCEPTED, REQUESTS), totalRequests: 140, totalAccepted: 61 });

const NONE_YET = overview({
  daily: daily(
    ACCEPTED.map(() => 0),
    REQUESTS.map(() => 0),
  ),
  totalRequests: 0,
  totalAccepted: 0,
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
const attribute = (html: string, name: string) => {
  const found = html.match(new RegExp(`${name}="([^"]*)"`));
  return found ? JSON.parse(found[1].replace(/&quot;/g, '"')) : null;
};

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

describe("the Overview's friends via suggestions card", () => {
  it("is titled 'Friends via suggestions · last 7 days' and shows the friendships accepted in the last 7 complete days", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const card = sectionTitled(await renderPage(), CARD);
    expect(card).not.toBe("");
    // 12: the 7 days to yesterday, leaving out today's 6 so far.
    expect(textOf(card)).toMatch(new RegExp(`^${CARD} 12\\b`));
    expect(textOf(card)).toContain("to yesterday");
  });

  it("shows the change against the 7 days before", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const card = sectionTitled(await renderPage(), CARD);
    // 12 against 8: up 4.
    expect(textOf(card)).toContain("▲ 4");
  });

  it("shows a fall against the 7 days before as ▼", async () => {
    const falling = [0, 2, 3, 1, 0, 2, 3, 1, 1, 0, 2, 1, 0, 3, 1, 0];
    loadOverview.mockResolvedValue(overview({ daily: daily(falling, REQUESTS), totalRequests: 140, totalAccepted: 61 }));
    const card = sectionTitled(await renderPage(), CARD);
    // 8 against 12: down 4.
    expect(textOf(card)).toMatch(new RegExp(`^${CARD} 8\\b`));
    expect(textOf(card)).toContain("▼ 4");
  });

  it("says 'N requests sent in the same 7 days · N of N accepted all time'", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const card = sectionTitled(await renderPage(), CARD);
    expect(textOf(card)).toContain("27 requests sent in the same 7 days · 61 of 140 accepted all time");
  });

  it("draws a small trend of friendships accepted per day over the chosen period", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const card = sectionTitled(await renderPage(), CARD);
    expect(card).toContain(`d="${sparklinePath(ACCEPTED)}"`);
  });

  it("shows 0 everywhere when nothing has been recorded yet", async () => {
    loadOverview.mockResolvedValue(NONE_YET);
    const card = sectionTitled(await renderPage(), CARD);
    expect(card).not.toBe("");
    expect(textOf(card)).toMatch(new RegExp(`^${CARD} 0\\b`));
    expect(textOf(card)).toContain("0 requests sent in the same 7 days · 0 of 0 accepted all time");
  });

  it("counts the days before tracking began as 0, so a short 'All' period still shows its figures", async () => {
    // "All" starts at the first record: three days, the last of them today.
    loadOverview.mockResolvedValue(
      overview({
        daily: [
          { day: "2027-01-01", requests: 3, accepted: 2 },
          { day: "2027-01-02", requests: 2, accepted: 1 },
          { day: "2027-01-03", requests: 4, accepted: 4 },
        ],
        totalRequests: 9,
        totalAccepted: 7,
      }),
    );
    const card = sectionTitled(await renderPage("all"), CARD);
    // 3 accepted in the complete days, against 0 the week before.
    expect(textOf(card)).toMatch(new RegExp(`^${CARD} 3\\b`));
    expect(textOf(card)).toContain("▲ 3");
    expect(textOf(card)).toContain("5 requests sent in the same 7 days · 7 of 9 accepted all time");
  });
});

describe("the Overview's friends via suggestions per day chart", () => {
  it("is titled 'Friends via suggestions per day' and charts the friendships accepted each day, zeros included", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const panel = sectionTitled(await renderPage(), CHART);
    expect(panel).not.toBe("");
    expect(attribute(panel, "data-test-days")).toEqual(ACCEPTED.map((value, index) => [dayOf(index), value]));
  });

  it("gives the requests sent each day as a detail for its tooltip", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const panel = sectionTitled(await renderPage(), CHART);
    expect(attribute(panel, "data-test-details")).toEqual(REQUESTS.map((value) => expect.arrayContaining([value])));
  });

  it("gives the total accepted over the period in its subtitle", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    const panel = sectionTitled(await renderPage(), CHART);
    const subtitle = panel.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    expect(subtitle).not.toBeNull();
    expect(textOf(subtitle![1])).toMatch(new RegExp(`\\b${ACCEPTED_TOTAL}\\b`));
  });

  it("says 'No friends added via suggestions yet' when it has nothing to show, and charts zeros", async () => {
    loadOverview.mockResolvedValue(NONE_YET);
    const panel = sectionTitled(await renderPage(), CHART);
    expect(panel).toContain('data-test-empty="No friends added via suggestions yet"');
    expect(attribute(panel, "data-test-days")).toEqual(ACCEPTED.map((_, index) => [dayOf(index), 0]));
    const subtitle = panel.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    expect(subtitle).not.toBeNull();
    expect(textOf(subtitle![1])).toMatch(/\b0\b/);
  });

  it("follows the period chosen with the 30 days / 90 days / All links", async () => {
    loadOverview.mockResolvedValue(WITH_FRIENDS);
    for (const [range, expected] of [
      [undefined, "30"],
      ["90", "90"],
      ["all", "all"],
    ] as const) {
      loadOverview.mockClear();
      const panel = sectionTitled(await renderPage(range), CHART);
      expect(panel, `range ${range}`).not.toBe("");
      expect(loadOverview.mock.calls, `range ${range}`).toEqual([[expected]]);
    }
  });
});
