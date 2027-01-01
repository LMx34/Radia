// The usage heatmap's panel (UsageHeatmapPanel in
// src/features/admin/usage-heatmap.tsx): the "Show" dropdown with its three
// views, each view's subtitle and empty text, and the table, with days across
// and hours down, every cell with its number, shaded in the admin blue against
// the busiest cell of the view being shown. There's no browser here, so
// React's hooks are the stand-ins from ../posts/hooks-kit.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageHeatmap } from "@/features/admin/data";
import type { HeatmapView } from "@/features/admin/usage-heatmap";
import { event, render, resetHooks } from "../posts/hooks-kit";
import { DAYS, heatmapPanel, HOURS, looksOf, readDropdown, readHeatmap, restOf, shadeOf, subtitleOf, TITLE, VIEWS } from "./heatmap";
import { all, parse, rowsOf, wordsOf, type Node } from "./outline";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("../posts/hooks-kit");
  return withTestHooks(await importOriginal<typeof import("react")>());
});

const { UsageHeatmapPanel } = await import("@/features/admin/usage-heatmap");

beforeEach(() => {
  resetHooks();
  for (const spy of Object.values(router)) spy.mockClear();
});

// 24 hours of 7 days, 0 except for the cells given as "day hour".
const gridWith = (cells: Record<string, number>) => HOURS.map((hour) => DAYS.map((day) => cells[`${day} ${hour}`] ?? 0));
const NOBODY = gridWith({});
// Every cell different, and every view different from the others.
const EVERY = {
  visits: HOURS.map((_, hour) => DAYS.map((_, day) => hour * 7 + day)),
  picks: HOURS.map((_, hour) => DAYS.map((_, day) => 200 + hour * 7 + day)),
  mix: HOURS.map((_, hour) => DAYS.map((_, day) => 400 + hour * 7 + day)),
  visitsSince: "2027-01-02",
} satisfies UsageHeatmap;

const MONTH = "the last 30 days";

// The panel, and its dropdown to choose from. Drawing it again with other
// figures or another period keeps its state, as React does.
function open(heatmap: Partial<UsageHeatmap>, { period = MONTH, initialView }: { period?: string; initialView?: HeatmapView } = {}) {
  const props = { heatmap: { visits: NOBODY, picks: NOBODY, mix: NOBODY, visitsSince: null, ...heatmap }, period, ...(initialView && { initialView }) };
  const view = render(createElement(UsageHeatmapPanel, props), renderToStaticMarkup);
  const selects = () => view.all((found) => found.type === "select");
  return {
    panel: () => heatmapPanel(parse(view.markup())),
    choose(value: HeatmapView) {
      expect(selects(), "dropdowns").toHaveLength(1);
      (selects()[0].props.onChange as (change: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
      // The dropdown itself shows the choice (or is left to keep it by itself).
      expect([undefined, value]).toContain(selects()[0].props.value);
    },
  };
}
const numbersIn = (panel: Node) => readHeatmap(panel).rows.map((row) => row.numbers);
const asWritten = (grid: number[][]) => grid.map((row) => row.map(String));

function cellAt(panel: Node, place: string): Node {
  const [day, hour] = place.split(" ");
  const cell = readHeatmap(panel).rows.find((row) => row.hour === hour)?.cells[DAYS.indexOf(day)];
  expect(cell, `the cell for ${place}`).toBeDefined();
  return cell as Node;
}

describe("the usage heatmap's dropdown", () => {
  it("is labelled 'Show', with Visits, Song picks and Midweek Mix picks in that order, under the panel's title", () => {
    const panel = open(EVERY).panel();
    expect(wordsOf(all(panel, "h2")[0])).toBe(TITLE);
    const { name, options } = readDropdown(panel);
    expect(name).toBe("Show");
    expect(options).toEqual(VIEWS.map(({ value, label }) => ({ value, label })));
  });

  it("starts on Visits", () => {
    const panel = open(EVERY).panel();
    expect(readDropdown(panel).chosen).toEqual(["visits"]);
    expect(numbersIn(panel)).toEqual(asWritten(EVERY.visits));
  });

  it.each(VIEWS)("starts on $label when that's the view it's given", ({ value, counts }) => {
    const panel = open(EVERY, { initialView: value }).panel();
    expect(readDropdown(panel).chosen).toEqual([value]);
    expect(numbersIn(panel)).toEqual(asWritten(EVERY[value]));
    expect(subtitleOf(panel).startsWith(`${counts} · `)).toBe(true);
  });

  it("changes the table and the subtitle at once, there and back, without going to another address or reloading", () => {
    const heatmap = open(EVERY);
    for (const value of ["picks", "mix", "visits"] as const) {
      heatmap.choose(value);
      const panel = heatmap.panel();
      expect(numbersIn(panel)).toEqual(asWritten(EVERY[value]));
      expect(subtitleOf(panel).startsWith(`${VIEWS.find((view) => view.value === value)?.counts} · `)).toBe(true);
    }
    for (const spy of Object.values(router)) expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the choice when the page's period changes", () => {
    open(EVERY).choose("mix");
    const later = { ...EVERY, mix: gridWith({ "Wed 8pm": 6 }) };
    const panel = open(later, { period: "the last 90 days" }).panel();
    expect(numbersIn(panel)).toEqual(asWritten(later.mix));
    expect(subtitleOf(panel)).toBe(`${VIEWS[2].counts} · over the last 90 days`);
  });

  it("goes back to Visits when the page is reloaded", () => {
    open(EVERY).choose("picks");
    resetHooks(); // nothing kept, as on a new page
    const panel = open(EVERY).panel();
    expect(readDropdown(panel).chosen).toEqual(["visits"]);
    expect(numbersIn(panel)).toEqual(asWritten(EVERY.visits));
  });
});

describe("the usage heatmap's subtitle", () => {
  it.each(VIEWS.flatMap((view) => ["the last 30 days", "the last 90 days", "all time"].map((period) => ({ ...view, period }))))(
    "says what $label counts, over $period",
    ({ value, counts, period }) => {
      expect(subtitleOf(open({ ...EVERY, visitsSince: null }, { period, initialView: value }).panel())).toBe(`${counts} · over ${period}`);
    },
  );

  it.each(["the last 30 days", "the last 90 days", "all time"])("ends with the day counting began for Visits, over %s", (period) => {
    expect(subtitleOf(open(EVERY, { period }).panel())).toBe(`${VIEWS[0].counts} · over ${period} · counting began 2 Jan`);
  });

  it("still says when counting began when nobody visited in the period", () => {
    expect(subtitleOf(open({ visitsSince: "2026-12-31" }).panel())).toBe(`${VIEWS[0].counts} · over ${MONTH} · counting began 31 Dec`);
  });

  it.each(VIEWS.slice(1))("doesn't say when counting began for $label", ({ value, counts }) => {
    expect(subtitleOf(open(EVERY, { initialView: value }).panel())).toBe(`${counts} · over ${MONTH}`);
  });
});

describe("the usage heatmap's table", () => {
  it.each(VIEWS)("has a column for each day from Mon to Sun and a row for each hour from 12am to 11pm ($label)", ({ value }) => {
    const { days, rows } = readHeatmap(open(EVERY, { initialView: value }).panel());
    expect(days).toEqual(DAYS);
    expect(rows.map((row) => row.hour)).toEqual(HOURS);
  });

  it("shows all 168 cells, 0 included, when only one has anybody in it", () => {
    const visits = gridWith({ "Sun 11pm": 1 });
    const numbers = numbersIn(open({ visits }).panel());
    expect(numbers.flat()).toHaveLength(168);
    expect(numbers).toEqual(asWritten(visits));
  });
});

describe("the usage heatmap's shading", () => {
  const SOME = { visits: gridWith({ "Mon 6pm": 20, "Tue 7am": 10, "Sat 12am": 5, "Sun 12pm": 1 }) };

  it("is in the admin blue, in proportion to the busiest cell, which is the strongest", () => {
    const panel = open(SOME).panel();
    const strongest = shadeOf(cellAt(panel, "Mon 6pm"));
    expect(strongest).toBeGreaterThan(0);
    expect(shadeOf(cellAt(panel, "Tue 7am")) / strongest).toBeCloseTo(0.5, 1);
    expect(shadeOf(cellAt(panel, "Sat 12am")) / strongest).toBeCloseTo(0.25, 1);
    expect(shadeOf(cellAt(panel, "Sun 12pm")) / strongest).toBeCloseTo(0.05, 1);
    expect(shadeOf(cellAt(panel, "Sun 12pm"))).toBeGreaterThan(0);
    for (const place of ["Mon 6pm", "Tue 7am", "Sat 12am"]) expect(looksOf(cellAt(panel, place))).toMatch(/admin-series-1(?!\d)/);
  });

  it("leaves a 0 with no shading", () => {
    const panel = open(SOME).panel();
    expect(shadeOf(cellAt(panel, "Mon 6pm"))).toBeGreaterThan(0);
    expect(shadeOf(cellAt(panel, "Tue 6pm"))).toBe(0);
    expect(shadeOf(cellAt(panel, "Mon 7pm"))).toBe(0);
  });

  it("goes by the busiest cell of the view being shown, not the other views' numbers", () => {
    const heatmap = open({ visits: gridWith({ "Fri 8pm": 200 }), picks: gridWith({ "Sat 9am": 4, "Sat 10am": 2 }), mix: gridWith({ "Tue 7am": 1 }) });
    const strongest = shadeOf(cellAt(heatmap.panel(), "Fri 8pm"));
    expect(strongest).toBeGreaterThan(0);
    heatmap.choose("picks");
    expect(shadeOf(cellAt(heatmap.panel(), "Sat 9am"))).toBeCloseTo(strongest, 2);
    expect(shadeOf(cellAt(heatmap.panel(), "Sat 10am")) / strongest).toBeCloseTo(0.5, 1);
    heatmap.choose("mix");
    expect(shadeOf(cellAt(heatmap.panel(), "Tue 7am"))).toBeCloseTo(strongest, 2);
  });

  it("keeps the number readable on the strongest shade (a contrast of at least 4.5 to 1)", () => {
    const cell = cellAt(open(SOME).panel(), "Mon 6pm");
    const strength = shadeOf(cell);
    expect(strength).toBeGreaterThan(0);
    const [card, blue, text] = [colour("admin-card"), colour("admin-series-1"), textColour(cell)];
    const shaded = card.map((part, index) => part + (blue[index] - part) * strength);
    expect(contrast(text, shaded)).toBeGreaterThanOrEqual(4.5);
  });
});

// On a phone 390px wide, the page's margins (24px a side) and the panel's
// (16px a side, with a 1px edge) leave 308px. What the eight columns need is
// reckoned low: their sideways padding, and 6px for each character.
describe("the usage heatmap on a phone", () => {
  it("leaves room for all seven days, with two-figure numbers, without scrolling sideways", () => {
    const panel = open({ visits: HOURS.map(() => DAYS.map(() => 88)) }).panel();
    expect(readHeatmap(panel).days).toEqual(DAYS);
    const rows = rowsOf(all(panel, "table")[0]);
    const widths = rows[0].map((_, column) => Math.max(...rows.map((cells) => paddingOf(cells[column]) + wordsOf(cells[column]).length * 6)));
    expect(widths.reduce((total, width) => total + width, 0)).toBeLessThanOrEqual(308);
  });
});

describe("the usage heatmap with nothing in the period", () => {
  it.each(VIEWS)("says $empty instead of the table for $label, whatever the other views have, and keeps the dropdown", ({ value, empty }) => {
    const panel = open({ ...EVERY, [value]: NOBODY }, { initialView: value }).panel();
    expect(restOf(panel)).toBe(empty);
    expect(all(panel, "table")).toEqual([]);
    expect(readDropdown(panel)).toMatchObject({ name: "Show", chosen: [value] });
  });

  it("lets another view be chosen from an empty one, and back", () => {
    const heatmap = open({ ...EVERY, visits: NOBODY });
    heatmap.choose("picks");
    expect(numbersIn(heatmap.panel())).toEqual(asWritten(EVERY.picks));
    heatmap.choose("visits");
    expect(restOf(heatmap.panel())).toBe("No visits recorded yet");
  });
});

// A cell's padding, left and right, in pixels: Tailwind's p-, px-, pl- and
// pr- classes that apply on a phone (4px a step, or as written in brackets).
function paddingOf(cell: Node): number {
  const classes = (cell.attributes.class ?? "").split(" ");
  const size = (names: string[]) => {
    for (const name of names) {
      const found = classes.map((one) => one.match(new RegExp(`^${name}-(?:\\[([\\d.]+)px\\]|(px|[\\d.]+))$`))).find(Boolean);
      if (found) return found[1] ? Number(found[1]) : found[2] === "px" ? 1 : Number(found[2]) * 4;
    }
    return 0;
  };
  return size(["pl", "px", "p"]) + size(["pr", "px", "p"]);
}

// --- Colours, as globals.css sets them -----------------------------------------

const CSS = readFileSync(new URL("../../../../src/app/globals.css", import.meta.url), "utf8");

function colour(name: string): number[] {
  const hex = CSS.match(new RegExp(`--color-${name}:\\s*#([0-9a-f]{6})`, "i"))?.[1];
  if (!hex) throw new Error(`Test set-up: globals.css has no colour called ${name}.`);
  return [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

// The colour of a cell's number: its own, or the admin centre's usual one.
function textColour(cell: Node): number[] {
  const looks = looksOf(cell);
  if (/(?<![\w:-])text-white\b/.test(looks)) return [255, 255, 255];
  if (/(?<![\w:-])text-black\b/.test(looks)) return [0, 0, 0];
  const own = looks.match(/(?<![\w:-])text-(admin-[a-z]+(?:-\d+)?)/) ?? looks.match(/(?<![\w-])color:\s*var\(--color-(admin-[\w-]+)\)/);
  return colour(own?.[1] ?? "admin-text");
}

function contrast(one: number[], other: number[]): number {
  const [light, dark] = [one, other].map(luminance).sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
function luminance(rgb: number[]): number {
  const [red, green, blue] = rgb.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
