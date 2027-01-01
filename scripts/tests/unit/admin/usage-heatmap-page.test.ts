// "When people use Radia" on the admin Overview (src/app/admin/page.tsx): where
// it sits, the period and figures it's given, that changing the period leaves
// the same panel in place (so it keeps the view chosen), and that it and the
// rest of the page don't take each other down when some figures can't be loaded.
//
// Only the database (./database.ts), the admin check, next/link,
// next/navigation, Recharts (./recharts.ts) and the clock are stand-ins.
import { isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageHeatmapPanel } from "@/features/admin/usage-heatmap";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { heatmapOf, NOW, OVERVIEW } from "./figures";
import { DAYS, heatmapPanel, HOURS, readDropdown, readHeatmap, restOf, subtitleOf, TITLE } from "./heatmap";
import { all, textsOf, wordsOf, type Node } from "./outline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: OverviewPage } = await import("@/app/admin/page");

const HEATMAP = "admin_usage_heatmap";
const BEFORE = "GIF comments per day";
const AFTER = "Picks by join week";
const COUNTS = "Different people who opened Radia in each hour, Brisbane time";
const FAILED = "Couldn’t load the usage heatmap. Please try again.";
const RETENTION_FAILED = "Couldn’t load the retention figures. Please try again.";
const DOWN = { code: "57014", message: "Too slow" };

const titlesOf = (page: Node) => all(page, "h2").map(wordsOf);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.reset();
  database.answers(OVERVIEW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the 'When people use Radia' panel", () => {
  it("sits after 'GIF comments per day' and before 'Picks by join week'", async () => {
    const titles = titlesOf(await drawPage(OverviewPage));
    const place = titles.indexOf(BEFORE);
    expect(titles.slice(place, place + 3)).toEqual([BEFORE, TITLE, AFTER]);
  });

  it("takes the full width, not one of the charts' two columns", async () => {
    const page = await drawPage(OverviewPage);
    const panel = heatmapPanel(page);
    const isTwoColumns = (one: Node) => /(^|[\s:])grid-cols-2\b/.test(one.attributes.class ?? "");
    const spansAll = (one: Node) => /(^|[\s:])col-span-(2|full)\b/.test(one.attributes.class ?? "");
    // The two-column grid holding it, if any, must have it across both columns.
    const holders = all(page, (one) => isTwoColumns(one) && all(one, (node) => node === panel).length > 0);
    for (const holder of holders) {
      const part = holder.children.find((child): child is Node => typeof child !== "string" && (child === panel || all(child, (node) => node === panel).length > 0));
      expect(part && spansAll(part), "spans both columns").toBe(true);
    }
  });

  it.each([
    [{}, "2026-11-17", "over the last 30 days"],
    [{ range: "90" }, "2026-09-18", "over the last 90 days"],
    [{ range: "all" }, null, "over all time"],
  ])("covers the period chosen at the top of the page, and says so (%j)", async (search, from, words) => {
    const panel = heatmapPanel(await drawPage(OverviewPage, search));
    expect(database.argsFor(HEATMAP)).toEqual([{ p_from: from, p_to: "2026-12-16" }]);
    expect(subtitleOf(panel)).toBe(`${COUNTS} · ${words} · counting began 2 Dec`);
  });

  it("starts on Visits, with each count under its day and beside its hour", async () => {
    database.answer(HEATMAP, heatmapOf({ visits: (weekday, hour) => (weekday - 1) * 24 + hour, picks: () => 500, mix: () => 600 }, "2026-12-02"));
    const panel = heatmapPanel(await drawPage(OverviewPage));
    expect(readDropdown(panel).chosen).toEqual(["visits"]);
    const { days, rows } = readHeatmap(panel);
    expect(days).toEqual(DAYS);
    expect(rows.map((row) => [row.hour, ...row.numbers])).toEqual(HOURS.map((name, hour) => [name, ...DAYS.map((_, day) => String(day * 24 + hour))]));
  });

  it("is still there, with its dropdown, before any visits are recorded", async () => {
    database.answer(HEATMAP, heatmapOf({ picks: () => 3 }, null));
    const panel = heatmapPanel(await drawPage(OverviewPage));
    expect(subtitleOf(panel)).toBe(`${COUNTS} · over the last 30 days`);
    expect(restOf(panel)).toBe("No visits recorded yet");
    expect(readDropdown(panel).options).toHaveLength(3);
  });

  it("stays the same panel when the period changes, so the view chosen is kept", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const placeFor = (search: Record<string, string>) => placeOf(OverviewPage({ searchParams: Promise.resolve(search), params: Promise.resolve({}) }), UsageHeatmapPanel);
    const place = await placeFor({});
    expect(place, "the panel's place on the page").not.toBeNull();
    expect(await placeFor({ range: "90" })).toEqual(place);
    expect(await placeFor({ range: "all" })).toEqual(place);
  });
});

// Where a component is in what a page draws: each part on the way to it, with
// its key and its place among the others. React keeps a component's state
// between two draws only if these are all the same. Null if it isn't there.
async function placeOf(node: ReactNode | Promise<ReactNode>, component: unknown): Promise<string[] | null> {
  const drawn = await node;
  if (Array.isArray(drawn)) {
    for (const [index, child] of drawn.entries()) {
      const found = await placeOf(child, component);
      if (found) return [`part ${index}`, ...found];
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(drawn)) return null;
  const { type, key, props } = drawn;
  const name = typeof type === "function" ? type.name : String(type);
  const here = `${name} ${key ?? "without a key"}`;
  if (type === component) return [here];
  let inside: ReactNode | Promise<ReactNode> = props.children;
  if (typeof type === "function") {
    try {
      inside = await (type as (props: object) => ReactNode | Promise<ReactNode>)(props);
    } catch {
      return null; // a chart, which only works while React is drawing it
    }
  }
  const found = await placeOf(inside, component);
  return found && [here, ...found];
}

describe("the Overview when some figures don't load", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows a message in the heatmap's place, and everything else, when only the heatmap fails", async () => {
    const before = titlesOf(await drawPage(OverviewPage));
    database.fail(HEATMAP, DOWN);
    const page = await drawPage(OverviewPage);
    const texts = textsOf(page);
    expect(texts.filter((text) => text === FAILED)).toHaveLength(1);
    expect(texts.indexOf(FAILED)).toBeGreaterThan(texts.lastIndexOf(BEFORE));
    expect(texts.indexOf(FAILED)).toBeLessThan(texts.indexOf(AFTER));
    expect(titlesOf(page)).toEqual(before.filter((title) => title !== TITLE));
  });

  it.each(["admin_retention_weeks", "admin_cohorts"])("still shows the heatmap when the retention figures fail (%s)", async (name) => {
    database.fail(name, DOWN);
    const page = await drawPage(OverviewPage);
    expect(readHeatmap(heatmapPanel(page)).rows).toHaveLength(24);
    const texts = textsOf(page);
    expect(texts).toContain(RETENTION_FAILED);
    expect(texts).not.toContain(FAILED);
  });

  it("shows both messages, and the rest, when the heatmap and the retention figures fail", async () => {
    database.fail(HEATMAP, DOWN);
    database.fail("admin_cohorts", DOWN);
    const page = await drawPage(OverviewPage);
    expect(textsOf(page)).toEqual(expect.arrayContaining([FAILED, RETENTION_FAILED]));
    expect(titlesOf(page)).toEqual(expect.arrayContaining(["Total users", "Daily active users", BEFORE, "Latency · last 7 days"]));
  });
});
