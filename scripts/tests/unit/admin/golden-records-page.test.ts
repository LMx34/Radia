// Golden records on the admin Overview (src/app/admin/page.tsx): two cards and
// two charts, and what shows when their figures can't be loaded. Only the
// database (./database.ts), the admin check, next/link, next/navigation,
// Recharts (./recharts.ts) and the clock are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { OVERVIEW } from "./figures";
import { all, hasClass, rowsOf, textsOf, wordsOf, type Node } from "./outline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: OverviewPage } = await import("@/app/admin/page");

const GAVE = "Gave a golden record this week";
const GIVEN = "Golden records given · last 7 days";
const RATE_CHART = "Golden record rate per week";
const DAILY_CHART = "Golden records per day";
const DAY = 86_400_000;
const WEEK = 7 * DAY;
// Wednesday 10 February 2027, midday in Brisbane. The latest reveal was Sunday 7 February.
const NOW = Date.parse("2027-02-10T02:00:00Z");
const LATEST = Date.parse("2027-02-07T03:00:00Z");

// By weeks before the latest reveal.
const WEEKS = [
  { eligible: 37, gave: 25 }, // 68%
  { eligible: 32, gave: 24 }, // 75%
  { eligible: 30, gave: 12 }, // 40%
];
const weekRows = ({ p_latest, p_weeks }: Record<string, unknown>) =>
  Array.from({ length: Number(p_weeks) }, (_, index) => {
    const ago = Number(p_weeks) - 1 - index;
    return { reveal_at: new Date(Date.parse(String(p_latest)) - ago * WEEK).toISOString(), ...(WEEKS[ago] ?? { eligible: 20, gave: 1 }) };
  });
// Each day's, ending today. Today's is the same as a week ago's, so the last 7
// days come to 26 whether today is counted or not.
const DAILY = [1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5, 6, 0, 6, 2];
const dailyRows = DAILY.map((golden_records, index) => ({
  day: new Date(Date.parse("2027-02-10T00:00:00Z") - (DAILY.length - 1 - index) * DAY).toISOString().slice(0, 10),
  golden_records,
}));

const cardOf = (page: Node, title: string): Node => {
  const found = all(page, "section").filter((one) => wordsOf(all(one, "h2")[0] ?? "") === title);
  expect(found, `one card or chart titled “${title}”`).toHaveLength(1);
  return found[0]!;
};
const titlesOf = (page: Node) => all(page, "h2").map(wordsOf);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "error").mockImplementation(() => {});
  database.reset();
  database.answers(OVERVIEW);
  database.answer("admin_golden_record_weeks", weekRows);
  database.answer("admin_daily_golden_records", dailyRows);
  database.answer("admin_golden_record_months", [{ this_month: 31, last_month: 58 }]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the cards", () => {
  it("says what share gave one this week, against last week's final share, in grey", async () => {
    const card = cardOf(await drawPage(OverviewPage), GAVE);
    expect(wordsOf(card)).toContain("68%");
    expect(wordsOf(card)).toContain("25 of 37");
    expect(wordsOf(card)).toContain("75%");
    expect(all(card, (one) => hasClass(one, "text-admin-up") || hasClass(one, "text-admin-down"))).toEqual([]);
  });

  it("has nothing to compare the first week with", async () => {
    vi.setSystemTime(Date.parse("2027-01-05T02:00:00Z"));
    const card = cardOf(await drawPage(OverviewPage), GAVE);
    expect(wordsOf(card)).toContain("25 of 37");
    expect(wordsOf(card)).not.toContain("75%");
  });

  it("counts the golden records given in the last 7 days", async () => {
    const card = cardOf(await drawPage(OverviewPage), GIVEN);
    expect(textsOf(card)).toContain("26");
  });
});

describe("the charts", () => {
  it("shows, for each week, how many gave one and their share of those who could", async () => {
    const chart = cardOf(await drawPage(OverviewPage), RATE_CHART);
    const rows = rowsOf(all(chart, "table")[0]!).map((cells) => cells.map(wordsOf).join(" "));
    expect(rows.find((row) => /^7 Feb\b/.test(row))).toMatch(/\b25\b.*\b68%/);
    expect(rows.find((row) => /^31 Jan\b/.test(row))).toMatch(/\b24\b.*\b75%/);
    expect(rows.find((row) => /^24 Jan\b/.test(row))).toMatch(/\b12\b.*\b40%/);
  });

  it("shows how many were given each day", async () => {
    const chart = cardOf(await drawPage(OverviewPage), DAILY_CHART);
    const rows = rowsOf(all(chart, "table")[0]!).slice(1).map((cells) => wordsOf(cells[1]!));
    expect(rows).toEqual(DAILY.map(String));
  });

  it.each([
    [{}, "2027-01-12", "17 Jan"],
    [{ range: "90" }, "2026-11-13", "3 Jan"],
  ])("follow the page's period (%j)", async (search, from, firstWeek) => {
    const chart = cardOf(await drawPage(OverviewPage, search), RATE_CHART);
    expect(database.argsFor("admin_daily_golden_records")).toEqual([{ p_from: from, p_to: "2027-02-10" }]);
    const weeks = rowsOf(all(chart, "table")[0]!).slice(1).map((cells) => wordsOf(cells[0]!));
    expect(weeks).toContain(firstWeek);
    expect(weeks).toHaveLength((LATEST - Date.parse(firstWeek === "3 Jan" ? "2027-01-03T03:00:00Z" : "2027-01-17T03:00:00Z")) / WEEK + 1);
  });
});

describe("when the golden record figures can't be loaded", () => {
  it.each(["admin_golden_record_weeks", "admin_daily_golden_records", "admin_golden_record_months"])(
    "says so in their place, and everything else still shows (%s)",
    async (name) => {
      const before = titlesOf(await drawPage(OverviewPage));
      expect(before).toEqual(expect.arrayContaining([GAVE, GIVEN, RATE_CHART, DAILY_CHART]));
      database.fail(name, { code: "57014", message: "Too slow" });
      const page = await drawPage(OverviewPage);
      expect(titlesOf(page)).toEqual(before.filter((title) => ![GAVE, GIVEN, RATE_CHART, DAILY_CHART].includes(title)));
      expect(textsOf(page).filter((text) => /couldn’t load.*golden record/i.test(text)).length).toBeGreaterThan(0);
    },
  );
});
