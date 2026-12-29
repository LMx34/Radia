// The admin centre's pie chart (PieChart in src/features/admin/charts.tsx):
// every slice is written out in a legend with its count and percentage, so it
// reads without colour or hovering, and with nobody in it at all it says so.
// The pie itself is drawn from the slices.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PieChart } from "@/features/admin/charts";
import { rowFor, textOf, visible } from "./markup";

// Recharts draws nothing outside a browser, so its pie becomes one path with
// the values it was given. (A pie drawn by hand needs no stand-in.)
vi.mock("recharts", async (importOriginal) => {
  const { createElement: make } = await import("react");
  const frame = ({ children }: { children?: ReactNode }) => make("div", null, children);
  type PieProps = { data?: Record<string, unknown>[]; dataKey?: string | ((row: Record<string, unknown>) => unknown) };
  return {
    ...(await importOriginal<typeof import("recharts")>()),
    ResponsiveContainer: frame,
    PieChart: frame,
    Pie: ({ data = [], dataKey = "value" }: PieProps) =>
      make("svg", null, make("path", { d: data.map((row) => (typeof dataKey === "function" ? dataKey(row) : row[dataKey])).join(" ") })),
    Tooltip: () => null,
    Legend: () => null,
  };
});

const LABELS = ["Confirmed", "Maybe later", "Don’t ask again", "No answer yet"];
const TITLE = "Where everyone stands";

const draw = (figures: [count: number, percent: number][]) =>
  renderToStaticMarkup(
    createElement(PieChart, { title: TITLE, slices: figures.map(([count, percent], index) => ({ label: LABELS[index], count, percent })) }),
  );

// The numbers in a slice's legend row, as anyone can see it: ["9", "45%"].
const numbersFor = (markup: string, label: string) =>
  (rowFor(visible(markup), label, LABELS).match(/\d+%?/g) ?? []).sort((one, other) => one.length - other.length);

// The shapes drawn: paths, arcs drawn as dashed strokes, or a conic gradient.
const drawing = (markup: string) =>
  [...visible(markup).matchAll(/(?:\sd="[^"]*"|stroke-dash(?:array|offset)="[^"]*"|conic-gradient\([^"]*)/g)].map(([shape]) => shape);

describe("PieChart", () => {
  it("draws a pie whose slices follow the figures", () => {
    const one = drawing(draw([[9, 45], [5, 25], [2, 10], [4, 20]]));
    const other = drawing(draw([[2, 10], [4, 20], [9, 45], [5, 25]]));
    expect(one.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    expect(other).not.toEqual(one);
  });

  it("writes each slice's count and percentage beside its label, without hovering", () => {
    const markup = draw([[9, 45], [5, 25], [2, 10], [4, 20]]);
    expect(LABELS.map((label) => numbersFor(markup, label))).toEqual([["9", "45%"], ["5", "25%"], ["2", "10%"], ["4", "20%"]]);
  });

  it("keeps the slices nobody is in, with 0 and 0%", () => {
    const markup = draw([[3, 100], [0, 0], [0, 0], [0, 0]]);
    expect(LABELS.map((label) => numbersFor(markup, label))).toEqual([["3", "100%"], ["0", "0%"], ["0", "0%"], ["0", "0%"]]);
  });

  it("has an empty state when there's nobody at all, and no broken numbers", () => {
    // The words that aren't the title, the labels or the figures.
    const otherWords = (markup: string) =>
      [TITLE, ...LABELS].reduce((text, known) => text.replaceAll(known, " "), textOf(visible(markup))).replace(/[\d%().,·:–-]/g, " ").trim();
    const empty = draw([[0, 0], [0, 0], [0, 0], [0, 0]]);
    expect(otherWords(empty)).toMatch(/\w+ \w+/);
    expect(otherWords(empty)).not.toBe(otherWords(draw([[9, 45], [5, 25], [2, 10], [4, 20]])));
    expect(empty).not.toMatch(/NaN|Infinity/);
  });

  it("is titled for screen readers", () => {
    expect(textOf(draw([[9, 45], [5, 25], [2, 10], [4, 20]]))).toContain(TITLE);
  });
});
