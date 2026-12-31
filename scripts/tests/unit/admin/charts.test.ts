// The admin centre's seven charts (@/features/admin/charts): what each gives
// to Recharts (its axes, series, reference lines, margins and size), its
// tooltips, the labels and dots on it, its legend, its empty message and its
// table for screen readers. Recharts is a stand-in that writes down what it's
// given (./recharts.ts): points are at x = 100, 200… and y = 50, and bars are
// 20 by 10.
import { createElement, type ComponentProps, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  ColumnChart,
  DailyLineChart,
  HorizontalBarChart,
  LatencyTrendChart,
  MixTimelineChart,
  PieChart,
  WeeklyRateChart,
  type DailyPoint,
  type LatencyDay,
} from "@/features/admin/charts";
import { all, hasClass, parse, plainTimes, rowsOf, textsOf, wordsOf, type Node } from "./outline";

vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const BLUE = "var(--color-admin-series-1)";
const ORANGE = "var(--color-admin-series-2)";
const AQUA = "var(--color-admin-series-3)";
const GREY = "var(--color-admin-text-2)";
const TEXT = "var(--color-admin-text)";
const CARD = "var(--color-admin-card)";
const LINE = "var(--color-admin-axis)";
const GRID = "var(--color-admin-border)";
const RAISED = "var(--color-admin-raised)";

const TICK = { fill: GREY, fontSize: 12 };
const BOLD = { "font-size": "12", "font-weight": "600" };

// Recharts' own defaults, for whatever a chart leaves out, then the look the
// charts share: a line along the categories, none along the numbers.
const DEFAULTS = { allowDecimals: true, hide: false, interval: "preserveEnd", minTickGap: 5, tickCount: 5 };
const ALONG_THE_BOTTOM = { ...DEFAULTS, direction: "x", orientation: "bottom", type: "category", xAxisId: 0, tick: TICK, axisLine: { stroke: LINE }, tickLine: false };
const UP_THE_LEFT = { ...DEFAULTS, direction: "y", orientation: "left", type: "number", yAxisId: 0, tick: TICK, axisLine: false, tickLine: false };
const ON_THE_AXES = { xAxisId: 0, yAxisId: 0 };
const CURSOR_LINE = { cursor: { stroke: LINE, strokeWidth: 1 }, isAnimationActive: false };
const CURSOR_BAND = { cursor: { fill: RAISED }, isAnimationActive: false };

const given = (node: Node) => JSON.parse(node.attributes["data-is"]);

// What's drawn at each point, leaving out the points with nothing: the
// shape's own attributes, its words and which point it's at.
function marks(series: Node, tag: "rc-dot" | "rc-label") {
  return all(series, tag).flatMap((mark, at) =>
    all(mark, (one) => one.tag !== "g").map((shape) => ({ at, ...shape.attributes, ...(wordsOf(shape) ? { says: wordsOf(shape) } : {}) })),
  );
}

function read<P extends object>(Chart: ComponentType<P>, props: P) {
  const tree = parse(renderToStaticMarkup(createElement(Chart, props)));
  const [size] = all(tree, "rc-size");
  const [chart] = all(tree, "rc-chart");
  const [readers] = all(tree, (one) => hasClass(one, "sr-only") && all(one, "table").length > 0);
  const box = all(tree, (one) => one.children.includes(size))[0];
  return {
    tree,
    size: { ...given(size), box: box.attributes.style },
    chart: given(chart),
    grid: all(chart, "rc-grid").map(given),
    axes: all(chart, "rc-axis").map(given),
    references: all(chart, "rc-reference").map(given),
    tooltip: all(chart, "rc-tooltip").map(given),
    // Each point's tooltip: its title, then each row's value and name, with its colour if it has one.
    tooltips: all(chart, "rc-tip").map((tip) => [
      wordsOf(all(tip, "p")[0]),
      ...all(tip, "li").map((row) => {
        const colour = all(row, "span").map((one) => one.attributes.style ?? "").join("");
        return [...textsOf(row), ...(colour ? [colour.replace("background:", "")] : [])];
      }),
    ]),
    hiddenTooltip: all(chart, "rc-hidden").map(wordsOf),
    series: all(chart, "rc-series").map((one) => ({
      ...given(one),
      dots: marks(one, "rc-dot"),
      labels: marks(one, "rc-label"),
      cells: all(one, "rc-cell").map(given),
    })),
    legend: all(tree, "ul")
      .filter((list) => all(list, "svg").length > 0)
      .flatMap((list) => all(list, "li"))
      .map((item) => {
        const [shape] = all(item, (one) => one.tag === "line" || one.tag === "rect");
        const { stroke, fill } = shape.attributes;
        return [wordsOf(item), stroke ?? fill, shape.tag === "rect" ? "box" : shape.attributes["stroke-dasharray"] ? "dash" : "line"];
      }),
    // The message over the chart when there's nothing on it.
    message: box.children.filter((one): one is Node => typeof one !== "string" && one !== size).map(wordsOf),
    readers: readers ? { caption: wordsOf(all(readers, "caption")[0]), rows: rowsOf(readers).map((cells) => cells.map(wordsOf)) } : null,
  };
}

// Everything a series was given, without what's drawn on it.
const settings = (series: object) => Object.fromEntries(Object.entries(series).filter(([name]) => !["dots", "labels", "cells"].includes(name)));

const FULL_SIZE = (height: number) => ({ width: "100%", height: "100%", initialDimension: { width: 600, height }, box: `height:${height}px` });
const label = (at: number, says: string, place: object) => ({ at, says, fill: TEXT, ...BOLD, ...place });
const dot = (at: number, fill: string) => ({ at, cx: String((at + 1) * 100), cy: "50", r: "4", fill, stroke: CARD, "stroke-width": "2" });

// --- The daily line ------------------------------------------------------------------

describe("DailyLineChart", () => {
  const DAYS: DailyPoint[] = [
    { day: "2026-12-12", value: 4, details: [{ name: "visits", value: 1300 }] },
    { day: "2026-12-13", value: 1500, details: [{ name: "visits", value: 2100 }] },
    { day: "2026-12-14", value: 0, details: [{ name: "visits", value: 0 }] },
    { day: "2026-12-15", value: 96, details: [{ name: "visits", value: 97 }] },
  ];
  const draw = (days: DailyPoint[], height?: number) =>
    read(DailyLineChart, { title: "Daily active users", valueName: "active users", emptyText: "No visits yet", days, height });
  const valuesOnly = (...values: number[]) => values.map((value, index) => ({ day: `2026-12-1${index}`, value }));

  it("draws the values as an area over the days, against an axis from 0 to a round number", () => {
    const { chart, grid, axes, series, size } = draw(DAYS);
    expect(size).toEqual(FULL_SIZE(280));
    expect(chart).toEqual({ kind: "AreaChart", layout: "horizontal", accessibilityLayer: true, margin: { top: 24, right: 12, bottom: 0, left: -8 } });
    expect(grid).toEqual([{ horizontal: true, vertical: false, stroke: GRID }]);
    expect(axes).toEqual([
      {
        ...ALONG_THE_BOTTOM,
        minTickGap: 24,
        interval: "preserveStartEnd",
        along: ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"],
        written: ["12 Dec", "13 Dec", "14 Dec", "15 Dec"],
      },
      { ...UP_THE_LEFT, allowDecimals: false, domain: [0, 2000], width: 44, along: [0, 1, 25, 1500, 12_900], written: ["0", "1", "25", "1,500", "12.9K"] },
    ]);
    expect(series).toHaveLength(1);
    expect(settings(series[0])).toEqual({
      kind: "area",
      ...ON_THE_AXES,
      connectNulls: false,
      type: "linear",
      name: "active users",
      values: [4, 1500, 0, 96],
      stroke: BLUE,
      strokeWidth: 2,
      fill: BLUE,
      fillOpacity: 0.12,
      activeDot: { r: 4, stroke: CARD, strokeWidth: 2, fill: BLUE },
      isAnimationActive: false,
    });
  });

  it("takes another height", () => {
    expect(draw(DAYS, 200).size).toEqual(FULL_SIZE(200));
  });

  it("marks the average as a dashed line, named in the legend", () => {
    const { references, legend } = draw(DAYS);
    expect(references).toEqual([{ ...ON_THE_AXES, y: 400, stroke: GREY, strokeDasharray: "4 4" }]);
    expect(legend).toEqual([
      ["Active users", BLUE, "line"],
      ["Average (400.0 a day)", GREY, "dash"],
    ]);
  });

  it("labels and dots the highest day and the latest, the latest one's label to its left", () => {
    const [series] = draw(DAYS).series;
    expect(series.labels).toEqual([
      label(1, "1,500", { x: "200", y: "40", "text-anchor": "middle" }),
      label(3, "96", { x: "400", y: "40", "text-anchor": "end" }),
    ]);
    expect(series.dots).toEqual([dot(1, BLUE), dot(3, BLUE)]);
  });

  it("labels the first of several highest days, to its right when it's the first day", () => {
    const [series] = draw(valuesOnly(7, 7, 2)).series;
    expect(series.labels).toEqual([
      label(0, "7", { x: "100", y: "40", "text-anchor": "start" }),
      label(2, "2", { x: "300", y: "40", "text-anchor": "end" }),
    ]);
  });

  it("labels a single day once, to its right", () => {
    const [series] = draw(valuesOnly(7)).series;
    expect(series.labels).toEqual([label(0, "7", { x: "100", y: "40", "text-anchor": "start" })]);
    expect(series.dots).toEqual([dot(0, BLUE)]);
  });

  it("gives the day, the value and its details in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(DAYS);
    expect(tooltip).toEqual([CURSOR_LINE]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["Sat 12 Dec", ["4", "active users", BLUE], ["1,300", "visits"]],
      ["Sun 13 Dec", ["1,500", "active users", BLUE], ["2,100", "visits"]],
      ["Mon 14 Dec", ["0", "active users", BLUE], ["0", "visits"]],
      ["Tue 15 Dec", ["96", "active users", BLUE], ["97", "visits"]],
    ]);
  });

  it("gives the same in a table for screen readers, with a column for each detail", () => {
    expect(draw(DAYS).readers).toEqual({
      caption: "Daily active users",
      rows: [
        ["Day", "active users", "visits"],
        ["Sat 12 Dec", "4", "1300"],
        ["Sun 13 Dec", "1500", "2100"],
        ["Mon 14 Dec", "0", "0"],
        ["Tue 15 Dec", "96", "97"],
      ],
    });
    expect(draw(valuesOnly(3)).readers?.rows).toEqual([["Day", "active users"], ["Thu 10 Dec", "3"]]);
  });

  it.each([
    ["no days", [] as DailyPoint[]],
    ["only zeros", valuesOnly(0, 0)],
  ])("says so, with no average line, labels or dots, when there are %s", (_, days) => {
    const { message, references, series, axes, legend } = draw(days);
    expect(message).toEqual(["No visits yet"]);
    expect(references).toEqual([]);
    expect(series[0]).toMatchObject({ labels: [], dots: [] });
    expect(axes[1].domain).toEqual([0, 1]);
    expect(legend[1][0]).toBe("Average (0.0 a day)");
  });

  it("has no message when any day has a value", () => {
    expect(draw(DAYS).message).toEqual([]);
  });
});

// --- The latency trend ------------------------------------------------------------------

describe("LatencyTrendChart", () => {
  const DAYS: LatencyDay[] = [
    { day: "2026-12-12", p50: 400, p95: 900, samples: 12 },
    { day: "2026-12-13", p50: null, p95: null, samples: 0 },
    { day: "2026-12-14", p50: 420, p95: 1900, samples: 1 },
    { day: "2026-12-15", p50: 380, p95: null, samples: 1500 },
  ];
  const draw = (days: LatencyDay[], height?: number) => read(LatencyTrendChart, { title: "Song search", days, targetMs: 1000, height });

  it("draws p50 and p95 as two lines over the days, against tidy ticks from 0", () => {
    const { chart, grid, axes, series, size } = draw(DAYS);
    expect(size).toEqual(FULL_SIZE(280));
    expect(chart).toEqual({ kind: "LineChart", layout: "horizontal", accessibilityLayer: true, margin: { top: 12, right: 56, bottom: 0, left: -4 } });
    expect(grid).toEqual([{ horizontal: true, vertical: false, stroke: GRID }]);
    expect(axes).toEqual([
      {
        ...ALONG_THE_BOTTOM,
        minTickGap: 24,
        interval: "preserveStartEnd",
        along: ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"],
        written: ["12 Dec", "13 Dec", "14 Dec", "15 Dec"],
      },
      {
        ...UP_THE_LEFT,
        domain: [0, 2000],
        ticks: [0, 500, 1000, 1500, 2000],
        width: 52,
        along: [0, 500, 1000, 1500, 2000],
        written: ["0", "500ms", "1.0s", "1.5s", "2.0s"],
      },
    ]);
    const line = { kind: "line", ...ON_THE_AXES, type: "linear", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round", activeDot: { r: 4, stroke: CARD, strokeWidth: 2 }, connectNulls: false, isAnimationActive: false };
    expect(series).toHaveLength(2);
    expect(settings(series[0])).toEqual({ ...line, name: "p50 (typical)", stroke: BLUE, values: [400, null, 420, 380] });
    expect(settings(series[1])).toEqual({ ...line, name: "p95 (slow but common)", stroke: ORANGE, values: [900, null, 1900, null] });
  });

  it("takes another height", () => {
    expect(draw(DAYS, 200).size).toEqual(FULL_SIZE(200));
  });

  it("keeps the target in view, as a labelled dashed line, when every timing is faster", () => {
    const { axes, references, legend } = draw([{ day: "2026-12-12", p50: 100, p95: 200, samples: 9 }]);
    expect(axes[1].domain).toEqual([0, 2000]);
    expect(references).toEqual([
      {
        ...ON_THE_AXES,
        y: 1000,
        stroke: GREY,
        strokeDasharray: "4 4",
        label: { value: "Target", position: "insideTopRight", fill: GREY, fontSize: 11, fontWeight: 600 },
      },
    ]);
    expect(legend).toEqual([
      ["p50 (typical)", BLUE, "line"],
      ["p95 (slow but common)", ORANGE, "line"],
      ["Target (1.0s)", GREY, "dash"],
    ]);
  });

  it("writes the latest p50 and the latest p95 at the end of their lines, whichever day each was", () => {
    const [p50, p95] = draw(DAYS).series;
    expect(p50.labels).toEqual([label(3, "380ms", { x: "408", y: "54" })]);
    expect(p95.labels).toEqual([label(2, "1.9s", { x: "308", y: "54" })]);
  });

  it("dots only the days with no neighbour to join", () => {
    const [p50, p95] = draw(DAYS).series;
    expect(p50.dots).toEqual([dot(0, BLUE)]);
    expect(p95.dots).toEqual([dot(0, ORANGE), dot(2, ORANGE)]);
  });

  it("gives the day, both percentiles, the target and the timings in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(DAYS);
    const row = (p50: string, p95: string, count: string, name: string) => [
      [p50, "p50 (typical)", BLUE],
      [p95, "p95 (slow but common)", ORANGE],
      ["1.0s", "target"],
      [count, name],
    ];
    expect(tooltip).toEqual([CURSOR_LINE]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["Sat 12 Dec", ...row("400ms", "900ms", "12", "timings")],
      ["Sun 13 Dec", ...row("–", "–", "0", "timings")],
      ["Mon 14 Dec", ...row("420ms", "1.9s", "1", "timing")],
      ["Tue 15 Dec", ...row("380ms", "–", "1,500", "timings")],
    ]);
  });

  it("gives the same day by day in a table for screen readers", () => {
    expect(draw(DAYS).readers).toEqual({
      caption: "Song search, day by day",
      rows: [
        ["Day", "p50", "p95", "Timings"],
        ["Sat 12 Dec", "400ms", "900ms", "12"],
        ["Sun 13 Dec", "–", "–", "0"],
        ["Mon 14 Dec", "420ms", "1.9s", "1"],
        ["Tue 15 Dec", "380ms", "–", "1500"],
      ],
    });
  });

  it("says there are no timings only when no day has one", () => {
    expect(draw([]).message).toEqual(["No timings in this period"]);
    expect(draw([DAYS[1]]).message).toEqual(["No timings in this period"]);
    expect(draw(DAYS).message).toEqual([]);
  });
});

// --- Horizontal bars ----------------------------------------------------------------------

describe("HorizontalBarChart", () => {
  type Props = ComponentProps<typeof HorizontalBarChart>;
  const P50 = { key: "p50", label: "p50 (typical)", color: BLUE };
  const P95 = { key: "p95", label: "p95 (slow)", color: ORANGE };
  const ONE: Props = {
    title: "Percentiles",
    series: [P50],
    targetMs: 1500,
    rows: [
      { name: "Apple", values: { p50: 560 } },
      { name: "Deezer", values: { p50: 2300 } },
      { name: "Other", values: { p50: null } },
    ],
  };
  const TWO: Props = {
    title: "By provider",
    categoryName: "Provider",
    labelWidth: 150,
    series: [P50, P95],
    rows: [
      { name: "Apple", values: { p50: 560, p95: 1200 }, notes: [{ name: "timings", value: "50" }, { name: "failed", value: "2%" }] },
      { name: "Deezer", values: { p50: 800, p95: null } },
    ],
  };
  const COUNTS: Props = {
    title: "Switched off",
    categoryName: "Kind",
    format: "count",
    series: [{ key: "people", label: "People", color: BLUE }],
    rows: [
      { name: "The reveal", values: { people: 3 } },
      { name: "Comments", values: { people: 0 } },
      { name: "Unknown", values: { people: null } },
    ],
  };
  const draw = (props: Props) => read(HorizontalBarChart, props);

  it("draws a thick bar per row, with the names down the left and room above for the target", () => {
    const { chart, grid, axes, series, size, legend } = draw(ONE);
    expect(size).toEqual(FULL_SIZE(3 * 36 + 32 + 22));
    expect(chart).toEqual({ kind: "BarChart", layout: "vertical", accessibilityLayer: true, margin: { top: 22, right: 52, bottom: 0, left: 0 }, barGap: 2, barCategoryGap: "22%" });
    expect(grid).toEqual([{ horizontal: false, vertical: true, stroke: GRID }]);
    expect(axes).toEqual([
      {
        ...ALONG_THE_BOTTOM,
        type: "number",
        axisLine: false,
        domain: [0, 2500],
        ticks: [0, 500, 1000, 1500, 2000, 2500],
        along: [0, 500, 1000, 1500, 2000, 2500],
        written: ["0", "500ms", "1.0s", "1.5s", "2.0s", "2.5s"],
      },
      {
        ...UP_THE_LEFT,
        type: "category",
        tick: { fill: TEXT, fontSize: 12 },
        axisLine: { stroke: LINE },
        width: 140,
        along: ["Apple", "Deezer", "Other"],
        written: ["Apple", "Deezer", "Other"],
      },
    ]);
    expect(series).toHaveLength(1);
    expect(settings(series[0])).toEqual({ kind: "bar", ...ON_THE_AXES, name: "p50 (typical)", values: [560, 2300, null], fill: BLUE, barSize: 18, radius: [0, 4, 4, 0], isAnimationActive: false });
    expect(series[0]).not.toHaveProperty("stackId");
    expect(legend).toEqual([]);
  });

  it("draws two thinner bars side by side per row for two series, named in a legend", () => {
    const { chart, axes, series, size, legend, references } = draw(TWO);
    expect(size).toEqual(FULL_SIZE(2 * 44 + 32 + 4));
    expect(chart.margin).toEqual({ top: 4, right: 52, bottom: 0, left: 0 });
    expect(axes[0].domain).toEqual([0, 2000]);
    expect(axes[1].width).toBe(150);
    expect(series.map(({ name, values, fill, barSize, stackId }) => ({ name, values, fill, barSize, stackId }))).toEqual([
      { name: "p50 (typical)", values: [560, 800], fill: BLUE, barSize: 12, stackId: undefined },
      { name: "p95 (slow)", values: [1200, null], fill: ORANGE, barSize: 12, stackId: undefined },
    ]);
    expect(legend).toEqual([
      ["p50 (typical)", BLUE, "box"],
      ["p95 (slow)", ORANGE, "box"],
    ]);
    expect(references).toEqual([]);
  });

  it("marks the target with a labelled dashed line, and keeps it in view", () => {
    const { references, axes } = draw({ ...ONE, rows: [{ name: "Apple", values: { p50: 10 } }] });
    expect(references).toEqual([
      {
        ...ON_THE_AXES,
        x: 1500,
        stroke: GREY,
        strokeDasharray: "4 4",
        label: { value: "Target 1.5s", position: "top", fill: GREY, fontSize: 11, fontWeight: 600 },
      },
    ]);
    expect(axes[0].domain).toEqual([0, 2000]);
  });

  it("writes each bar's value at its tip, and nothing for a missing one", () => {
    expect(draw(ONE).series[0].labels).toEqual([label(0, "560ms", { x: "126", y: "59" }), label(1, "2.3s", { x: "226", y: "59" })]);
    expect(draw(TWO).series[1].labels).toEqual([label(0, "1.2s", { x: "126", y: "59" })]);
  });

  it("gives every series, the target and the row's notes in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(TWO);
    expect(tooltip).toEqual([CURSOR_BAND]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["Apple", ["560ms", "p50 (typical)", BLUE], ["1.2s", "p95 (slow)", ORANGE], ["50", "timings"], ["2%", "failed"]],
      ["Deezer", ["800ms", "p50 (typical)", BLUE], ["–", "p95 (slow)", ORANGE]],
    ]);
    expect(draw(ONE).tooltips[2]).toEqual(["Other", ["–", "p50 (typical)", BLUE], ["1.5s", "target"]]);
  });

  it("writes whole counts instead of times, leaving ticks between them blank", () => {
    const { axes, series, tooltips, readers } = draw(COUNTS);
    expect(axes[0]).toMatchObject({ domain: [0, 4], ticks: [0, 1, 2, 3, 4], written: ["0", "1", "2", "3", "4"] });
    expect(draw({ ...COUNTS, rows: [{ name: "The reveal", values: { people: 1 } }] }).axes[0]).toMatchObject({
      ticks: [0, 0.5, 1, 1.5, 2],
      written: ["0", "", "1", "", "2"],
    });
    expect(series[0].labels.map((one: { says: string }) => one.says)).toEqual(["3", "0"]);
    expect(tooltips.map((tip) => tip[1])).toEqual([["3", "People", BLUE], ["0", "People", BLUE], ["–", "People", BLUE]]);
    expect(readers?.rows).toEqual([["Kind", "People"], ["The reveal", "3"], ["Comments", "0"], ["Unknown", "–"]]);
  });

  it("writes values its own way when given one", () => {
    const { axes, series, readers } = draw({ ...COUNTS, format: (value) => (value === null ? "none" : `${value} people`) });
    expect(axes[0].written).toEqual(["0", "1 people", "2 people", "3 people", "4 people"]);
    expect(series[0].labels[0].says).toBe("3 people");
    expect(readers?.rows.at(-1)).toEqual(["Unknown", "none"]);
  });

  it("gives the same in a table for screen readers, headed Measure unless told otherwise", () => {
    expect(draw(ONE).readers).toEqual({ caption: "Percentiles", rows: [["Measure", "p50 (typical)"], ["Apple", "560ms"], ["Deezer", "2.3s"], ["Other", "–"]] });
    expect(draw(TWO).readers).toEqual({ caption: "By provider", rows: [["Provider", "p50 (typical)", "p95 (slow)"], ["Apple", "560ms", "1.2s"], ["Deezer", "800ms", "–"]] });
  });

  it("says there are no timings only when every value is missing", () => {
    expect(draw({ ...ONE, rows: [ONE.rows[2]] }).message).toEqual(["No timings in this period"]);
    expect(draw({ ...COUNTS, rows: [COUNTS.rows[1]] }).message).toEqual([]);
    expect(draw(ONE).message).toEqual([]);
  });
});

// --- Columns ----------------------------------------------------------------------------------

describe("ColumnChart", () => {
  type Props = ComponentProps<typeof ColumnChart>;
  const SIDE_BY_SIDE: Props = {
    title: "Open rate vs completion rate",
    unit: "%",
    emptyText: "No opens yet",
    categories: [
      { key: "a", label: "Tue 1 Dec", dimmed: true, notes: [{ name: "accounts", value: "25" }] },
      { key: "b", label: "Tue 8 Dec", highlighted: true },
      { key: "c", label: "Tue 15 Dec", dimmed: true },
    ],
    series: [
      { key: "open", label: "Open rate", color: BLUE },
      { key: "done", label: "Completion rate", color: ORANGE },
    ],
    values: { a: { open: 48, done: 83 }, b: { open: 0, done: null } },
  };
  const STACKED: Props = {
    title: "Answers by day",
    emptyText: "No answers yet",
    stacked: true,
    categories: [
      { key: "a", label: "Tue 1 Dec" },
      { key: "b", label: "Tue 8 Dec" },
    ],
    series: [
      { key: "tue", label: "Tuesday", color: BLUE },
      { key: "wed", label: "Wednesday", color: ORANGE },
      { key: "thu", label: "Thursday", color: AQUA },
    ],
    values: { a: { tue: 700, wed: 300, thu: 200 }, b: { tue: 4, wed: null, thu: 1 } },
  };
  const ONE: Props = { ...STACKED, stacked: false, series: [STACKED.series[0]] };
  const draw = (props: Props) => read(ColumnChart, props);

  it("draws a column per series side by side, percentages always against 0 to 100%", () => {
    const { chart, grid, axes, series, size, legend, references } = draw(SIDE_BY_SIDE);
    expect(size).toEqual(FULL_SIZE(280));
    expect(chart).toEqual({ kind: "BarChart", layout: "horizontal", accessibilityLayer: true, margin: { top: 22, right: 8, bottom: 0, left: -8 }, barGap: 3, barCategoryGap: "24%" });
    expect(grid).toEqual([{ horizontal: true, vertical: false, stroke: GRID }]);
    const labels = ["Tue 1 Dec", "Tue 8 Dec", "Tue 15 Dec"];
    expect(axes).toEqual([
      { ...ALONG_THE_BOTTOM, interval: 0, along: labels, written: labels },
      { ...UP_THE_LEFT, allowDecimals: false, domain: [0, 100], width: 44, along: [0, 1, 25, 1500, 12_900], written: ["0%", "1%", "25%", "1,500%", "12.9K%"] },
    ]);
    const column = { kind: "bar", ...ON_THE_AXES, maxBarSize: 48, radius: [4, 4, 0, 0], isAnimationActive: false };
    expect(series).toHaveLength(2);
    expect(settings(series[0])).toEqual({ ...column, name: "Open rate", fill: BLUE, values: [48, 0, null] });
    expect(settings(series[1])).toEqual({ ...column, name: "Completion rate", fill: ORANGE, values: [83, null, null] });
    for (const one of series) for (const setting of ["stackId", "stroke", "strokeWidth"]) expect(one).not.toHaveProperty(setting);
    expect(legend).toEqual([
      ["Open rate", BLUE, "box"],
      ["Completion rate", ORANGE, "box"],
    ]);
    expect(references).toEqual([]);
  });

  it("fades the dimmed categories, and greys their labels", () => {
    const [open, done] = draw(SIDE_BY_SIDE).series;
    for (const series of [open, done]) expect(series.cells).toEqual([{ fillOpacity: 0.35 }, { fillOpacity: 1 }, { fillOpacity: 0.35 }]);
    expect(open.labels).toEqual([
      label(0, "48%", { x: "110", y: "44", "text-anchor": "middle", fill: GREY }),
      label(1, "0%", { x: "210", y: "44", "text-anchor": "middle" }),
    ]);
    expect(done.labels).toEqual([label(0, "83%", { x: "110", y: "44", "text-anchor": "middle", fill: GREY })]);
  });

  it("stacks the series with a gap between them, rounding only the top one", () => {
    const { series, axes, legend } = draw(STACKED);
    const stackIds = new Set(series.map((one) => one.stackId));
    expect(stackIds.size).toBe(1);
    expect([...stackIds][0]).toBeTruthy();
    expect(series.map(({ name, values, fill, stroke, strokeWidth, radius }) => ({ name, values, fill, stroke, strokeWidth, radius }))).toEqual([
      { name: "Tuesday", values: [700, 4], fill: BLUE, stroke: CARD, strokeWidth: 2, radius: 0 },
      { name: "Wednesday", values: [300, null], fill: ORANGE, stroke: CARD, strokeWidth: 2, radius: 0 },
      { name: "Thursday", values: [200, 1], fill: AQUA, stroke: CARD, strokeWidth: 2, radius: [4, 4, 0, 0] },
    ]);
    // Tall enough for the tallest stack (1,200), not the tallest series.
    expect(axes[1]).toMatchObject({ domain: [0, 2000], written: ["0", "1", "25", "1,500", "12.9K"] });
    expect(legend.map(([name]) => name)).toEqual(["Tuesday", "Wednesday", "Thursday"]);
  });

  it("writes each stack's total once, above its top", () => {
    const [tuesday, wednesday, thursday] = draw(STACKED).series;
    expect([tuesday.labels, wednesday.labels]).toEqual([[], []]);
    expect(thursday.labels).toEqual([
      label(0, "1,200", { x: "110", y: "44", "text-anchor": "middle" }),
      label(1, "5", { x: "210", y: "44", "text-anchor": "middle" }),
    ]);
  });

  it("scales to the tallest column when they aren't stacked, with no legend for one series", () => {
    const { axes, legend } = draw(ONE);
    expect(axes[1].domain).toEqual([0, 1000]);
    expect(legend).toEqual([]);
  });

  it("takes another height", () => {
    expect(draw({ ...ONE, height: 200 }).size).toEqual(FULL_SIZE(200));
  });

  it("gives every series, a stack's total and the category's notes in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(SIDE_BY_SIDE);
    expect(tooltip).toEqual([CURSOR_BAND]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["Tue 1 Dec", ["48%", "Open rate", BLUE], ["83%", "Completion rate", ORANGE], ["25", "accounts"]],
      ["Tue 8 Dec", ["0%", "Open rate", BLUE], ["–", "Completion rate", ORANGE]],
      ["Tue 15 Dec", ["–", "Open rate", BLUE], ["–", "Completion rate", ORANGE]],
    ]);
    expect(draw(STACKED).tooltips).toEqual([
      ["Tue 1 Dec", ["700", "Tuesday", BLUE], ["300", "Wednesday", ORANGE], ["200", "Thursday", AQUA], ["1,200", "in all"]],
      ["Tue 8 Dec", ["4", "Tuesday", BLUE], ["–", "Wednesday", ORANGE], ["1", "Thursday", AQUA], ["5", "in all"]],
    ]);
  });

  it("gives the same in a table for screen readers, with the total of a stack", () => {
    expect(draw(SIDE_BY_SIDE).readers).toEqual({
      caption: "Open rate vs completion rate",
      rows: [["", "Open rate", "Completion rate"], ["Tue 1 Dec", "48%", "83%"], ["Tue 8 Dec", "0%", "–"], ["Tue 15 Dec", "–", "–"]],
    });
    expect(draw(STACKED).readers).toEqual({
      caption: "Answers by day",
      rows: [["", "Tuesday", "Wednesday", "Thursday", "In all"], ["Tue 1 Dec", "700", "300", "200", "1,200"], ["Tue 8 Dec", "4", "–", "1", "5"]],
    });
  });

  it("shows its message only when every value is missing, not when they're 0", () => {
    expect(draw({ ...ONE, categories: [] }).message).toEqual(["No answers yet"]);
    expect(draw({ ...ONE, values: { a: { tue: null } } }).message).toEqual(["No answers yet"]);
    expect(draw({ ...ONE, values: { a: { tue: 0 } } }).message).toEqual([]);
  });
});

// --- The pie ------------------------------------------------------------------------------------

describe("PieChart", () => {
  const SLICES = [
    { label: "Confirmed", count: 1200, percent: 57 },
    { label: "Maybe later", count: 500, percent: 24 },
    { label: "Don’t ask again", count: 0, percent: 0 },
    { label: "No answer yet", count: 400, percent: 19 },
  ];
  const COLOURS = [BLUE, ORANGE, AQUA, GREY];
  const draw = (slices: typeof SLICES) => read(PieChart, { title: "Where everyone stands", slices });
  const nobody = SLICES.map((slice) => ({ ...slice, count: 0, percent: 0 }));

  it("draws the slices clockwise from the top, each in its own colour", () => {
    const { chart, series, size, axes } = draw(SLICES);
    expect(size).toEqual(FULL_SIZE(240));
    expect(chart).toMatchObject({ kind: "PieChart", accessibilityLayer: false });
    expect(axes).toEqual([]);
    expect(series).toHaveLength(1);
    expect(settings(series[0])).toEqual({
      kind: "pie",
      values: [1200, 500, 0, 400],
      names: SLICES.map((slice) => slice.label),
      outerRadius: "95%",
      startAngle: 90,
      endAngle: -270,
      stroke: CARD,
      strokeWidth: 2,
      isAnimationActive: false,
    });
    expect(series[0].cells).toEqual(COLOURS.map((fill) => ({ fill })));
  });

  it("gives a slice's name, count and share in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(SLICES);
    expect(tooltip).toEqual([{ isAnimationActive: false }]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["Confirmed", ["1,200", "of everyone (57%)", BLUE]],
      ["Maybe later", ["500", "of everyone (24%)", ORANGE]],
      ["Don’t ask again", ["0", "of everyone (0%)", AQUA]],
      ["No answer yet", ["400", "of everyone (19%)", GREY]],
    ]);
  });

  it("lists every slice beside it, in its colour, with its count and share", () => {
    const { tree } = draw(SLICES);
    const items = all(tree, "li").filter((item) => all(tree, "rc-tip").every((tip) => !all(tip, "li").includes(item)));
    expect(items.map((item) => [all(item, "span")[0].attributes.style, ...textsOf(item)])).toEqual([
      [`background:${BLUE}`, "Confirmed", "1,200", "57%"],
      [`background:${ORANGE}`, "Maybe later", "500", "24%"],
      [`background:${AQUA}`, "Don’t ask again", "0", "0%"],
      [`background:${GREY}`, "No answer yet", "400", "19%"],
    ]);
  });

  it("hides the drawing from screen readers, unless it's the message that there's nobody", () => {
    const hidden = (slices: typeof SLICES) => all(draw(slices).tree, (one) => all(one, "rc-size").length > 0 && "aria-hidden" in one.attributes).map((one) => one.attributes["aria-hidden"]);
    expect(hidden(SLICES)).toEqual(["true"]);
    expect(hidden(nobody)).toEqual(["false"]);
    expect(draw(SLICES).message).toEqual([]);
    expect(draw(nobody).message).toEqual(["No accounts yet"]);
  });
});

// --- The Midweek Mix timeline -----------------------------------------------------------------------

describe("MixTimelineChart", () => {
  // Midnight, 1am and 1pm on a Tuesday in Brisbane.
  const POINTS = [
    { hour: "2026-12-07T14:00:00.000Z", opened: 1, answered: 0, openedNotAnswered: 1 },
    { hour: "2026-12-07T15:00:00.000Z", opened: 5, answered: 2, openedNotAnswered: 3 },
    { hour: "2026-12-08T03:00:00.000Z", opened: 1100, answered: 40, openedNotAnswered: 1060 },
  ];
  const HOURS = ["Tue, 12 am", "Tue, 1 am", "Tue, 1 pm"];
  const draw = (points: typeof POINTS, height?: number) => read(MixTimelineChart, { title: "Opened vs answered", points, emptyText: "Nobody opened it", height });

  it("draws the two running totals as stepped lines over the hours, in Brisbane time", () => {
    const { chart, grid, axes, series, size, legend, references } = draw(POINTS);
    expect(size).toEqual(FULL_SIZE(280));
    expect(chart).toEqual({ kind: "LineChart", layout: "horizontal", accessibilityLayer: true, margin: { top: 12, right: 16, bottom: 0, left: -8 } });
    expect(grid).toEqual([{ horizontal: true, vertical: false, stroke: GRID }]);
    expect({ ...axes[0], written: axes[0].written.map(plainTimes) }).toEqual({
      ...ALONG_THE_BOTTOM,
      minTickGap: 32,
      interval: "preserveStartEnd",
      along: POINTS.map((point) => point.hour),
      written: HOURS,
    });
    expect(axes.slice(1)).toEqual([
      { ...UP_THE_LEFT, allowDecimals: false, domain: [0, 2000], width: 44, along: [0, 1, 25, 1500, 12_900], written: ["0", "1", "25", "1,500", "12.9K"] },
    ]);
    const line = { kind: "line", ...ON_THE_AXES, type: "stepAfter", connectNulls: false, strokeWidth: 2, dot: false, activeDot: { r: 4, stroke: CARD, strokeWidth: 2 }, isAnimationActive: false };
    expect(series).toHaveLength(2);
    expect(settings(series[0])).toEqual({ ...line, name: "Opened so far", stroke: BLUE, values: [1, 5, 1100] });
    expect(settings(series[1])).toEqual({ ...line, name: "Answered so far", stroke: ORANGE, values: [0, 2, 40] });
    expect(series.map((one) => one.labels)).toEqual([[], []]);
    expect(legend).toEqual([
      ["Opened so far", BLUE, "line"],
      ["Answered so far", ORANGE, "line"],
    ]);
    expect(references).toEqual([]);
  });

  it("takes another height", () => {
    expect(draw(POINTS, 200).size).toEqual(FULL_SIZE(200));
  });

  it("gives the hour, both totals and the gap between them in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(POINTS);
    expect(tooltip).toEqual([CURSOR_LINE]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips.map(([title, ...rows]) => [plainTimes(String(title)), ...rows])).toEqual([
      [HOURS[0], ["1", "opened so far", BLUE], ["0", "answered so far", ORANGE], ["1", "opened but not answered"]],
      [HOURS[1], ["5", "opened so far", BLUE], ["2", "answered so far", ORANGE], ["3", "opened but not answered"]],
      [HOURS[2], ["1,100", "opened so far", BLUE], ["40", "answered so far", ORANGE], ["1,060", "opened but not answered"]],
    ]);
  });

  it("gives the same hour by hour in a table for screen readers", () => {
    const { readers } = draw(POINTS);
    expect(readers?.caption).toBe("Opened vs answered, hour by hour");
    expect(readers?.rows.map(([hour, ...cells]) => [plainTimes(hour), ...cells])).toEqual([
      ["Hour", "Opened so far", "Answered so far", "Opened but not answered"],
      [HOURS[0], "1", "0", "1"],
      [HOURS[1], "5", "2", "3"],
      [HOURS[2], "1100", "40", "1060"],
    ]);
  });

  it("shows its message when nobody has opened it", () => {
    expect(draw([]).message).toEqual(["Nobody opened it"]);
    expect(draw([{ ...POINTS[0], opened: 0, openedNotAnswered: 0 }]).message).toEqual(["Nobody opened it"]);
    expect(draw(POINTS).message).toEqual([]);
  });
});

// --- The weekly rate ----------------------------------------------------------------------------------

describe("WeeklyRateChart", () => {
  const WEEKS = [
    { key: "1", label: "29 Nov", count: 4, outOf: 6, percent: 67 },
    { key: "2", label: "6 Dec", count: 0, outOf: 0, percent: null },
    { key: "3", label: "13 Dec", count: 1200, outOf: 4800, percent: 25 },
  ];
  const draw = (weeks: typeof WEEKS) => read(WeeklyRateChart, { title: "Submission rate", countLabel: "People who picked", rateLabel: "Share who picked", weeks, emptyText: "No reveals yet" });

  it("draws the people as columns against the left axis and the share as a line against the right one", () => {
    const { chart, grid, axes, series, size, legend, references } = draw(WEEKS);
    expect(size).toEqual(FULL_SIZE(280));
    expect(chart).toEqual({ kind: "ComposedChart", layout: "horizontal", accessibilityLayer: true, margin: { top: 24, right: 0, bottom: 0, left: -8 }, barCategoryGap: "24%" });
    expect(grid).toEqual([{ horizontal: true, vertical: false, stroke: GRID }]);
    const labels = ["29 Nov", "6 Dec", "13 Dec"];
    const numbers = { allowDecimals: false, width: 44, along: [0, 1, 25, 1500, 12_900] };
    expect(axes).toEqual([
      { ...ALONG_THE_BOTTOM, minTickGap: 12, interval: "preserveStartEnd", along: labels, written: labels },
      { ...UP_THE_LEFT, ...numbers, domain: [0, 2000], written: ["0", "1", "25", "1,500", "12.9K"] },
      { ...UP_THE_LEFT, ...numbers, allowDecimals: true, yAxisId: "rate", orientation: "right", domain: [0, 100], written: ["0%", "1%", "25%", "1500%", "12900%"] },
    ]);
    expect(series).toHaveLength(2);
    expect(settings(series[0])).toEqual({ kind: "bar", ...ON_THE_AXES, name: "People who picked", values: [4, 0, 1200], fill: BLUE, maxBarSize: 48, radius: [4, 4, 0, 0], isAnimationActive: false });
    expect(settings(series[1])).toEqual({
      kind: "line",
      xAxisId: 0,
      yAxisId: "rate",
      type: "linear",
      name: "Share who picked",
      values: [67, null, 25],
      stroke: ORANGE,
      strokeWidth: 2,
      connectNulls: false,
      dot: { r: 4, stroke: CARD, strokeWidth: 2, fill: ORANGE },
      activeDot: { r: 5, stroke: CARD, strokeWidth: 2, fill: ORANGE },
      isAnimationActive: false,
    });
    expect(legend).toEqual([
      ["People who picked", BLUE, "box"],
      ["Share who picked", ORANGE, "line"],
    ]);
    expect(references).toEqual([]);
  });

  it("writes only the latest week's share beside its point, outlined so it reads over a column", () => {
    const [columns, line] = draw(WEEKS).series;
    expect(columns.labels).toEqual([]);
    expect(line.labels).toEqual([label(2, "25%", { x: "300", y: "40", "text-anchor": "middle", stroke: CARD, "stroke-width": "4", "paint-order": "stroke" })]);
  });

  it("writes no share when the latest week had nobody to measure", () => {
    expect(draw(WEEKS.slice(0, 2)).series[1].labels).toEqual([]);
  });

  it("gives the week, the count, the share and how many out of how many in the tooltip", () => {
    const { tooltip, tooltips, hiddenTooltip } = draw(WEEKS);
    expect(tooltip).toEqual([CURSOR_BAND]);
    expect(hiddenTooltip).toEqual([""]);
    expect(tooltips).toEqual([
      ["29 Nov", ["4", "People who picked", BLUE], ["67%", "Share who picked", ORANGE], ["4 of 6", "people"]],
      ["6 Dec", ["0", "People who picked", BLUE], ["–", "Share who picked", ORANGE], ["0 of 0", "people"]],
      ["13 Dec", ["1,200", "People who picked", BLUE], ["25%", "Share who picked", ORANGE], ["1,200 of 4,800", "people"]],
    ]);
  });

  it("gives the same in a table for screen readers", () => {
    expect(draw(WEEKS).readers).toEqual({
      caption: "Submission rate",
      rows: [
        ["Week", "People who picked", "Share who picked", "Out of"],
        ["29 Nov", "4", "67%", "4 of 6"],
        ["6 Dec", "0", "–", "0 of 0"],
        ["13 Dec", "1,200", "25%", "1,200 of 4,800"],
      ],
    });
  });

  it("shows its message only when there are no weeks, not when nobody picked in them", () => {
    expect(draw([]).message).toEqual(["No reveals yet"]);
    expect(draw([WEEKS[1]]).message).toEqual([]);
  });
});
