"use client";

import type { ReactNode } from "react";
import { ResponsiveContainer } from "recharts";
import { describeCount, niceTop } from "../format";

// What the admin centre's charts (Recharts) share, drawn to the dataviz
// skill's specs: thin marks with rounded data ends, hairline gridlines, one
// y-axis (two only in WeeklyRateChart, which pairs a count with its
// percentage), a legend whenever there are two series, labels on the values
// that matter (the latest, the highest, every bar's tip), and a tooltip on
// hover and keyboard focus that lists every series. Each chart also has a
// table of the same numbers for screen readers, so the tooltip never gates a
// value. Animation is off: a dashboard should show its numbers straight away.

export const TEXT_2 = "var(--color-admin-text-2)";
export const TEXT = "var(--color-admin-text)";
export const CARD = "var(--color-admin-card)";
const GRID = "var(--color-admin-border)";
const AXIS = "var(--color-admin-axis)";
const TICK = { fill: TEXT_2, fontSize: 12 };

// --- Settings, spread onto Recharts' own parts ------------------------------------

// Hairlines across the chart, for values that go up.
export const ROW_LINES = { vertical: false, stroke: GRID } as const;
// Hairlines down the chart, for values that go across.
export const COLUMN_LINES = { horizontal: false, stroke: GRID } as const;

// The axis naming each day, week, prompt or row.
export const NAME_AXIS = { tick: TICK, axisLine: { stroke: AXIS }, tickLine: false } as const;
// The same through time, leaving out names that don't fit.
export const TIME_AXIS = { ...NAME_AXIS, interval: "preserveStartEnd" } as const;

// The axis of values: numbers only, no line.
export const VALUE_AXIS = { tick: TICK, axisLine: false, tickLine: false } as const;
export const COUNT_AXIS = { ...VALUE_AXIS, allowDecimals: false, tickCount: 5, width: 44, tickFormatter: describeCount } as const;
export const PERCENT_RANGE = [0, 100];

// From 0 to a round number with room above the highest value for its label.
export function countRange(highest: number): number[] {
  return [0, niceTop(highest * 1.1)];
}

export const STILL = { isAnimationActive: false } as const;
export const LINE_TOOLTIP = { ...STILL, cursor: { stroke: AXIS, strokeWidth: 1 } } as const;
export const BAR_TOOLTIP = { ...STILL, cursor: { fill: "var(--color-admin-raised)" } } as const;

// A dashed line across the chart for a target or an average.
export const DASHED = { stroke: TEXT_2, strokeDasharray: "4 4" } as const;

// A line's dot under the pointer.
export const ACTIVE_DOT = { r: 4, stroke: CARD, strokeWidth: 2 };

// A label at a reference line's right-hand end, above the line.
export function referenceLabel(text: string) {
  return { value: text, position: "insideTopRight" as const, fill: TEXT_2, fontSize: 11, fontWeight: 600 };
}

// --- Labels and dots ---------------------------------------------------------------

export const LABEL_FONT = { fontSize: 12, fontWeight: 600 };

export function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export type DotProps = { cx?: number; cy?: number; index?: number };

// A marked point on a line, or nothing where `shown` is false.
export function MarkedDot({ cx, cy, color, shown }: { cx?: number; cy?: number; color: string; shown: boolean }) {
  if (!shown || cx === undefined || cy === undefined) return <g />;
  return <circle cx={cx} cy={cy} r={4} fill={color} stroke={CARD} strokeWidth={2} />;
}

// --- The tooltip -------------------------------------------------------------------

export type TooltipRow = { name: string; value: string; color?: string };

function TooltipBox({ title, rows }: { title: string; rows: TooltipRow[] }) {
  return (
    <div className="min-w-40 rounded-md border border-admin-border bg-admin-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-admin-text">{title}</p>
      <ul className="grid gap-0.5">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center gap-2">
            {row.color ? (
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: row.color }} />
            ) : (
              <span aria-hidden="true" className="w-3" />
            )}
            <span className="font-semibold text-admin-text tabular-nums">{row.value}</span>
            <span className="text-admin-text-2">{row.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// A chart's tooltip: `describe` gives its title and rows for the point under
// the pointer.
export function tooltipOf<Point>(describe: (point: Point) => { title: string; rows: TooltipRow[] }) {
  return function ChartTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) {
    const point = payload?.[0]?.payload as Point | undefined;
    return active && point ? <TooltipBox {...describe(point)} /> : null;
  };
}

// --- Around the chart --------------------------------------------------------------

export type LegendItem = { label: string; color: string; shape: "line" | "dash" | "box" };

export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-admin-text-2">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <svg width="18" height="10" aria-hidden="true">
            {item.shape === "box" ? (
              <rect x="4" y="0" width="10" height="10" rx="2" fill={item.color} />
            ) : (
              <line
                x1="1"
                x2="17"
                y1="5"
                y2="5"
                stroke={item.color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={item.shape === "dash" ? "3 3" : undefined}
              />
            )}
          </svg>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

// The same numbers as a table, for screen readers.
export function ScreenReaderTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
  return (
    // In an sr-only box: a table ignores the 1px height sr-only gives it,
    // so a long one would stretch the page.
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((cell, index) =>
                index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>,
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The box a chart fills, with its message instead when there's nothing to draw.
export function ChartFrame({ height, empty, emptyText, children }: { height: number; empty: boolean; emptyText: string; children: ReactNode }) {
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
        {children}
      </ResponsiveContainer>
      {empty && (
        <p className="absolute inset-0 grid place-items-center text-sm text-admin-text-2">{emptyText}</p>
      )}
    </div>
  );
}

export type BarSeries = { key: string; label: string; color: string };
