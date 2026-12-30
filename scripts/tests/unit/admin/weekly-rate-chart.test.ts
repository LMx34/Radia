// The Overview's weekly charts (WeeklyRateChart in
// src/features/admin/charts.tsx): people as columns against the left-hand
// axis, a percentage as a line against a right-hand axis from 0 to 100%, a
// legend naming both, and a tooltip and a screen-reader table giving the
// week, the count, the percentage and "N of M".
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WeeklyRateChart, type WeeklyRatePoint } from "@/features/admin/charts";
import { textOf, visible } from "./markup";

// Recharts draws nothing outside a browser, so its parts become markers: each
// series with the values it reads from the chart's data, each axis with where
// it is and what it covers, and the tooltip once per week.
vi.mock("recharts", async (importOriginal) => {
  const { cloneElement, createContext, createElement: make, isValidElement, useContext } = await import("react");
  type Row = Record<string, unknown>;
  type Key = string | number | ((row: Row) => unknown);
  const Data = createContext<Row[]>([]);
  const read = (row: Row, key: Key) => (typeof key === "function" ? key(row) : row[key]) ?? null;
  const frame = ({ children }: { children?: ReactNode }) => make("div", null, children);
  const series = (kind: string) =>
    function Series({ data, dataKey, yAxisId = 0, connectNulls = false }: { data?: Row[]; dataKey: Key; yAxisId?: string | number; connectNulls?: boolean }) {
      const inherited = useContext(Data);
      const values = (data ?? inherited).map((row) => read(row, dataKey));
      return make("i", { "data-test-series": JSON.stringify({ kind, axis: String(yAxisId), values, connectNulls }) });
    };
  return {
    ...(await importOriginal<typeof import("recharts")>()),
    ResponsiveContainer: frame,
    ComposedChart: ({ data = [], children }: { data?: Row[]; children?: ReactNode }) => make(Data.Provider, { value: data }, make("div", null, children)),
    Bar: series("columns"),
    Line: series("line"),
    XAxis: () => null,
    YAxis: ({ yAxisId = 0, orientation = "left", domain }: { yAxisId?: string | number; orientation?: string; domain?: unknown }) =>
      make("i", { "data-test-axis": JSON.stringify({ id: String(yAxisId), side: orientation, domain }) }),
    CartesianGrid: () => null,
    ReferenceLine: () => null,
    Legend: () => null,
    Tooltip: ({ content }: { content?: unknown }) => {
      const rows = useContext(Data);
      return rows.map((row, index) => {
        const given = { active: true, label: row.label ?? row.name, payload: [{ payload: row }, { payload: row }] };
        const drawn = isValidElement(content) ? cloneElement(content, given as object) : make(content as ComponentType<object>, given);
        return make("aside", { key: index }, drawn);
      });
    },
  };
});

const WEEKS: WeeklyRatePoint[] = [
  { key: "1", label: "29 Nov", count: 4, outOf: 6, percent: 67 },
  { key: "2", label: "6 Dec", count: 0, outOf: 0, percent: null },
  { key: "3", label: "13 Dec", count: 12, outOf: 48, percent: 25 },
];
const TITLE = "Submission rate per week";
const EMPTY_TEXT = "Nothing here so far";

const draw = (weeks: WeeklyRatePoint[]) =>
  renderToStaticMarkup(createElement(WeeklyRateChart, { title: TITLE, countLabel: "Songs in", rateLabel: "Share in", weeks, emptyText: EMPTY_TEXT }));

const markers = <T>(markup: string, name: string): T[] =>
  [...markup.matchAll(new RegExp(`data-test-${name}="([^"]*)"`, "g"))].map(([, value]) => JSON.parse(value.replace(/&quot;/g, '"')) as T);
type Series = { kind: string; axis: string; values: unknown[]; connectNulls: boolean };
type Axis = { id: string; side: string; domain: unknown };

const tooltips = (markup: string) => [...markup.matchAll(/<aside>([\s\S]*?)<\/aside>/g)].map(([, tooltip]) => textOf(tooltip));
const tableRows = (markup: string) =>
  [...markup.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map(([row]) => textOf(row)).filter((words) => WEEKS.some((week) => words.startsWith(week.label)));

describe("WeeklyRateChart", () => {
  it("draws the people as columns against a left-hand axis", () => {
    const markup = draw(WEEKS);
    const columns = markers<Series>(markup, "series").filter((one) => one.kind === "columns");
    expect(columns.map((one) => one.values)).toEqual([[4, 0, 12]]);
    expect(markers<Axis>(markup, "axis").find((axis) => axis.id === columns[0].axis)?.side).toBe("left");
  });

  it("draws the percentage as a line against a right-hand axis from 0 to 100", () => {
    const markup = draw(WEEKS);
    const lines = markers<Series>(markup, "series").filter((one) => one.kind === "line");
    expect(lines).toHaveLength(1);
    expect(lines[0].values.filter((value) => value !== null)).toEqual([67, 25]);
    expect(markers<Axis>(markup, "axis").find((axis) => axis.id === lines[0].axis)).toMatchObject({ side: "right", domain: [0, 100] });
  });

  it("leaves a gap in the line for a week with nobody to measure", () => {
    const [line] = markers<Series>(draw(WEEKS), "series").filter((one) => one.kind === "line");
    expect(line).toMatchObject({ values: [67, null, 25], connectNulls: false });
  });

  it("has a legend naming the columns and the line", () => {
    const words = textOf(visible(draw(WEEKS)).replace(/<aside>[\s\S]*?<\/aside>/g, ""));
    expect(words).toContain("Songs in");
    expect(words).toContain("Share in");
  });

  it("gives the week, the count, the percentage and N of M in the tooltip", () => {
    const [first = "", empty = "", last = ""] = tooltips(draw(WEEKS));
    for (const part of [/29 Nov/, /\b4\b(?! of)/, /67%/, /\b4 of 6\b/]) expect(first).toMatch(part);
    for (const part of [/13 Dec/, /\b12\b(?! of)/, /25%/, /\b12 of 48\b/]) expect(last).toMatch(part);
    expect(empty).toMatch(/6 Dec/);
    expect(empty).not.toMatch(/\d%/);
  });

  it("gives the same in a table for screen readers, under the chart's title", () => {
    const markup = draw(WEEKS);
    const [first = "", empty = "", last = ""] = tableRows(markup);
    for (const part of [/^29 Nov/, /\b4\b(?! of)/, /67%/, /\b4 of 6\b/]) expect(first).toMatch(part);
    for (const part of [/^13 Dec/, /\b12\b(?! of)/, /25%/, /\b12 of 48\b/]) expect(last).toMatch(part);
    expect(empty).toMatch(/^6 Dec/);
    expect(empty).not.toMatch(/\d%/);
    expect(textOf(markup)).toContain(TITLE);
  });

  it("shows its empty text only when there are no weeks", () => {
    expect([draw([]).includes(EMPTY_TEXT), draw(WEEKS).includes(EMPTY_TEXT)]).toEqual([true, false]);
  });
});
