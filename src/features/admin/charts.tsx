"use client";

import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart as PieFrame,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
} from "recharts";
import { describeCount, describeDay, describeMs, niceTicks, niceTop, SERIES } from "./format";

// The admin centre's charts (Recharts), drawn to the dataviz skill's specs:
// thin marks with rounded data ends, hairline gridlines, one y-axis (two only
// in WeeklyRateChart, which pairs a count with its percentage), a
// legend whenever there are two series, labels on the values that matter
// (the latest, the highest, every bar's tip), and a tooltip on hover and
// keyboard focus that lists every series. Each chart also has a table of
// the same numbers for screen readers, so the tooltip never gates a value.
// Animation is off: a dashboard should show its numbers straight away.

const TEXT_2 = "var(--color-admin-text-2)";
const TEXT = "var(--color-admin-text)";
const GRID = "var(--color-admin-border)";
const AXIS = "var(--color-admin-axis)";
const CARD = "var(--color-admin-card)";
const TICK = { fill: TEXT_2, fontSize: 12 };
const LABEL_FONT = { fontSize: 12, fontWeight: 600 };

// --- Shared pieces -------------------------------------------------------------

type TooltipRow = { name: string; value: string; color?: string };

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
function ScreenReaderTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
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

function ChartFrame({ height, empty, emptyText, children }: { height: number; empty: boolean; emptyText: string; children: ReactNode }) {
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

// A label at a reference line's right-hand end, above the line.
function referenceLabel(text: string) {
  return { value: text, position: "insideTopRight" as const, fill: TEXT_2, fontSize: 11, fontWeight: 600 };
}

function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// --- Daily trend (active users, playbacks) --------------------------------------

export type DailyPoint = { day: string; value: number; details?: { name: string; value: number }[] };

// One point per Brisbane day as a 2px line over a faint wash, with the
// period's average as a dashed reference line (named in the legend). The
// latest day and the highest day carry their value, with a dot.
export function DailyLineChart({
  title,
  valueName,
  days,
  emptyText,
  height = 280,
}: {
  title: string;
  valueName: string;
  days: DailyPoint[];
  emptyText: string;
  height?: number;
}) {
  const values = days.map((day) => day.value);
  const most = Math.max(0, ...values);
  const highest = values.indexOf(most);
  const last = days.length - 1;
  const average = days.length ? values.reduce((sum, value) => sum + value, 0) / days.length : 0;
  const labelled = (index: number | undefined) => most > 0 && (index === last || index === highest);

  function PointLabel(props: LabelProps) {
    const { index, x, y, value } = props;
    const number = numeric(value);
    if (number === null || !labelled(index)) return null;
    // The latest point's label sits left of it, so it never runs off the edge.
    const anchor = index === last && index !== 0 ? "end" : index === 0 ? "start" : "middle";
    return (
      <text x={Number(x)} y={Number(y) - 10} textAnchor={anchor} fill={TEXT} {...LABEL_FONT}>
        {describeCount(number)}
      </text>
    );
  }

  function MarkedDot(props: { cx?: number; cy?: number; index?: number }) {
    const { cx, cy, index } = props;
    if (!labelled(index) || cx === undefined || cy === undefined) return <g key={index} />;
    return <circle key={index} cx={cx} cy={cy} r={4} fill={SERIES.blue} stroke={CARD} strokeWidth={2} />;
  }

  return (
    <figure>
      <Legend
        items={[
          { label: valueName[0].toUpperCase() + valueName.slice(1), color: SERIES.blue, shape: "line" },
          { label: `Average (${average.toFixed(1)} a day)`, color: TEXT_2, shape: "dash" },
        ]}
      />
      <ChartFrame height={height} empty={most === 0} emptyText={emptyText}>
        <AreaChart data={days} margin={{ top: 24, right: 12, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="day"
            tickFormatter={(day: string) => describeDay(day)}
            tick={TICK}
            axisLine={{ stroke: AXIS }}
            tickLine={false}
            minTickGap={24}
            interval="preserveStartEnd"
          />
          <YAxis
            allowDecimals={false}
            domain={[0, niceTop(most * 1.1)]}
            tickCount={5}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={describeCount}
          />
          <Tooltip
            cursor={{ stroke: AXIS, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const day = payload?.[0]?.payload as DailyPoint | undefined;
              if (!active || !day) return null;
              return (
                <TooltipBox
                  title={describeDay(day.day, true)}
                  rows={[
                    { name: valueName, value: describeCount(day.value), color: SERIES.blue },
                    ...(day.details ?? []).map((detail) => ({ name: detail.name, value: describeCount(detail.value) })),
                  ]}
                />
              );
            }}
          />
          {most > 0 && <ReferenceLine y={average} stroke={TEXT_2} strokeDasharray="4 4" />}
          <Area
            type="linear"
            dataKey="value"
            name={valueName}
            stroke={SERIES.blue}
            strokeWidth={2}
            fill={SERIES.blue}
            fillOpacity={0.12}
            dot={MarkedDot}
            activeDot={{ r: 4, stroke: CARD, strokeWidth: 2, fill: SERIES.blue }}
            isAnimationActive={false}
          >
            <LabelList dataKey="value" content={PointLabel} />
          </Area>
        </AreaChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={title}
        columns={["Day", valueName, ...(days[0]?.details ?? []).map((detail) => detail.name)]}
        rows={days.map((day) => [describeDay(day.day, true), day.value, ...(day.details ?? []).map((detail) => detail.value)])}
      />
    </figure>
  );
}

// --- Latency trend (daily p50 and p95 against the target) ----------------------

export type LatencyDay = { day: string; p50: number | null; p95: number | null; samples: number };

const TREND_LINES = [
  { key: "p50", label: "p50 (typical)", color: SERIES.blue },
  { key: "p95", label: "p95 (slow but common)", color: SERIES.orange },
] as const;

// Days whose value has no neighbour to join get a dot, so they still show.
function loneDot(values: (number | null)[], color: string) {
  function LoneDot(props: { cx?: number; cy?: number; index?: number }) {
    const { cx, cy, index = 0 } = props;
    const alone = values[index] !== null && (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null;
    if (!alone || cx === undefined || cy === undefined) return <g key={index} />;
    return <circle key={index} cx={cx} cy={cy} r={4} fill={color} stroke={CARD} strokeWidth={2} />;
  }
  return LoneDot;
}

export function LatencyTrendChart({
  title,
  days,
  targetMs,
  height = 280,
}: {
  title: string;
  days: LatencyDay[];
  targetMs: number;
  height?: number;
}) {
  const anything = days.some((day) => day.p50 !== null || day.p95 !== null);
  const highest = Math.max(targetMs, ...days.map((day) => Math.max(day.p95 ?? 0, day.p50 ?? 0)));

  // The latest value of each line carries its number at the line's end.
  const endLabel = (key: "p50" | "p95") => {
    const lastIndex = days.findLastIndex((day) => day[key] !== null);
    function EndLabel(props: LabelProps) {
      const { index, x, y, value } = props;
      const number = numeric(value);
      if (index !== lastIndex || number === null) return null;
      return (
        <text x={Number(x) + 8} y={Number(y) + 4} fill={TEXT} {...LABEL_FONT}>
          {describeMs(number)}
        </text>
      );
    }
    return EndLabel;
  };

  return (
    <figure>
      <Legend
        items={[
          ...TREND_LINES.map((line) => ({ label: line.label, color: line.color, shape: "line" as const })),
          { label: `Target (${describeMs(targetMs)})`, color: TEXT_2, shape: "dash" },
        ]}
      />
      <ChartFrame height={height} empty={!anything} emptyText="No timings in this period">
        <LineChart data={days} margin={{ top: 12, right: 56, bottom: 0, left: -4 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="day"
            tickFormatter={(day: string) => describeDay(day)}
            tick={TICK}
            axisLine={{ stroke: AXIS }}
            tickLine={false}
            minTickGap={24}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={[0, niceTop(highest * 1.05)]}
            ticks={niceTicks(highest * 1.05)}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={(value: number) => (value === 0 ? "0" : describeMs(value))}
          />
          <Tooltip
            cursor={{ stroke: AXIS, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const day = payload?.[0]?.payload as LatencyDay | undefined;
              if (!active || !day) return null;
              return (
                <TooltipBox
                  title={describeDay(day.day, true)}
                  rows={[
                    ...TREND_LINES.map((line) => ({ name: line.label, value: describeMs(day[line.key]), color: line.color })),
                    { name: "target", value: describeMs(targetMs) },
                    { name: day.samples === 1 ? "timing" : "timings", value: describeCount(day.samples) },
                  ]}
                />
              );
            }}
          />
          <ReferenceLine y={targetMs} stroke={TEXT_2} strokeDasharray="4 4" label={referenceLabel("Target")} />
          {TREND_LINES.map((line) => (
            <Line
              key={line.key}
              dataKey={line.key}
              name={line.label}
              stroke={line.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={loneDot(days.map((day) => day[line.key]), line.color)}
              activeDot={{ r: 4, stroke: CARD, strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            >
              <LabelList dataKey={line.key} content={endLabel(line.key)} />
            </Line>
          ))}
        </LineChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={`${title}, day by day`}
        columns={["Day", "p50", "p95", "Timings"]}
        rows={days.map((day) => [describeDay(day.day, true), describeMs(day.p50), describeMs(day.p95), day.samples])}
      />
    </figure>
  );
}

// --- Horizontal bars (percentiles, stages, breakdowns) ---------------------------

export type BarSeries = { key: string; label: string; color: string };
export type BarRow = {
  name: string;
  values: Record<string, number | null>;
  notes?: { name: string; value: string }[]; // extra lines in the tooltip
};

// A count on a bar or an axis. Ticks between whole numbers stay blank.
function wholeCount(value: number | null): string {
  if (value === null) return "–";
  return Number.isInteger(value) ? describeCount(value) : "";
}

// One row per category, with one bar per series (grouped when there are
// two), each bar's value at its tip, and an optional target line. Times in
// milliseconds by default.
export function HorizontalBarChart({
  title,
  rows,
  series,
  targetMs,
  format: chosenFormat = describeMs,
  labelWidth = 140,
  categoryName = "Measure",
}: {
  title: string;
  categoryName?: string; // the first column's heading in the screen-reader table
  rows: BarRow[];
  series: BarSeries[];
  targetMs?: number;
  // "count" is for whole numbers (server pages can't pass a function).
  format?: ((value: number | null) => string) | "count";
  labelWidth?: number;
}) {
  const format = chosenFormat === "count" ? wholeCount : chosenFormat;
  const data = rows.map((row) => ({ name: row.name, notes: row.notes, ...row.values }));
  const highest = Math.max(
    targetMs ?? 0,
    ...rows.flatMap((row) => series.map((one) => row.values[one.key] ?? 0)),
  );
  const anything = rows.some((row) => series.some((one) => row.values[one.key] !== null && row.values[one.key] !== undefined));
  const barSize = series.length > 1 ? 12 : 18;
  const rowHeight = series.length > 1 ? 44 : 36;
  const top = targetMs !== undefined ? 22 : 4;
  const height = rows.length * rowHeight + 32 + top;

  const tipLabel = (props: LabelProps) => {
    const { x, y, width, height: barHeight, value } = props;
    const number = numeric(value);
    if (number === null) return null;
    return (
      <text x={Number(x) + Number(width) + 6} y={Number(y) + Number(barHeight) / 2 + 4} fill={TEXT} {...LABEL_FONT}>
        {format(number)}
      </text>
    );
  };

  return (
    <figure>
      {series.length > 1 && <Legend items={series.map((one) => ({ label: one.label, color: one.color, shape: "box" }))} />}
      <ChartFrame height={height} empty={!anything} emptyText="No timings in this period">
        <BarChart data={data} layout="vertical" margin={{ top, right: 52, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis
            type="number"
            domain={[0, niceTop(highest * 1.05)]}
            ticks={niceTicks(highest * 1.05)}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value: number) => (value === 0 ? "0" : format(value))}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={labelWidth}
            tick={{ ...TICK, fill: TEXT }}
            axisLine={{ stroke: AXIS }}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--color-admin-raised)" }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as ({ name: string; notes?: BarRow["notes"] } & Record<string, unknown>) | undefined;
              if (!active || !row) return null;
              return (
                <TooltipBox
                  title={row.name}
                  rows={[
                    ...series.map((one) => ({ name: one.label, value: format(numeric(row[one.key])), color: one.color })),
                    ...(targetMs !== undefined ? [{ name: "target", value: describeMs(targetMs) }] : []),
                    ...(row.notes ?? []),
                  ]}
                />
              );
            }}
          />
          {targetMs !== undefined && (
            <ReferenceLine x={targetMs} stroke={TEXT_2} strokeDasharray="4 4" label={{ ...referenceLabel(`Target ${describeMs(targetMs)}`), position: "top" }} />
          )}
          {series.map((one) => (
            <Bar key={one.key} dataKey={one.key} name={one.label} fill={one.color} barSize={barSize} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey={one.key} content={tipLabel} />
            </Bar>
          ))}
        </BarChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={title}
        columns={[categoryName, ...series.map((one) => one.label)]}
        rows={rows.map((row) => [row.name, ...series.map((one) => format(row.values[one.key] ?? null))])}
      />
    </figure>
  );
}

// --- Columns (the Midweek Mix page: per prompt, per day) ------------------------

export type ColumnCategory = {
  key: string;
  label: string;
  highlighted?: boolean;
  dimmed?: boolean;
  notes?: { name: string; value: string }[]; // extra lines in the tooltip
};

// One column per category, with one bar per series side by side (or stacked,
// with the total above each stack), each value at its column's tip. Dimmed
// categories fade back so a highlighted one stands out, for context.
export function ColumnChart({
  title,
  categories,
  series,
  values,
  stacked = false,
  unit = "",
  emptyText,
  height = 280,
}: {
  title: string;
  categories: ColumnCategory[];
  series: BarSeries[];
  values: Record<string, Record<string, number | null>>;
  stacked?: boolean;
  unit?: "%" | "";
  emptyText: string;
  height?: number;
}) {
  const format = (value: number | null) => (value === null ? "–" : `${describeCount(value)}${unit}`);
  const data = categories.map((category) => ({ name: category.label, key: category.key, notes: category.notes, ...values[category.key] }));
  const total = (key: string) => series.reduce((sum, one) => sum + (values[key]?.[one.key] ?? 0), 0);
  const highest = Math.max(
    0,
    ...categories.map((category) =>
      stacked ? total(category.key) : Math.max(0, ...series.map((one) => values[category.key]?.[one.key] ?? 0)),
    ),
  );
  const anything = categories.some((category) =>
    series.some((one) => values[category.key]?.[one.key] !== null && values[category.key]?.[one.key] !== undefined),
  );

  // The value at a column's tip; stacked, the stack's total above its top.
  const tipLabel = (top: boolean) =>
    function TipLabel(props: LabelProps) {
      const { x, y, width, value, index } = props;
      const category = categories[index ?? -1];
      if (!category) return null;
      const number = stacked ? (top ? total(category.key) : null) : numeric(value);
      if (number === null) return null;
      return (
        <text
          x={Number(x) + Number(width) / 2}
          y={Number(y) - 6}
          textAnchor="middle"
          fill={category.dimmed ? TEXT_2 : TEXT}
          {...LABEL_FONT}
        >
          {format(number)}
        </text>
      );
    };

  return (
    <figure>
      {series.length > 1 && <Legend items={series.map((one) => ({ label: one.label, color: one.color, shape: "box" }))} />}
      <ChartFrame height={height} empty={!anything} emptyText={emptyText}>
        <BarChart data={data} margin={{ top: 22, right: 8, bottom: 0, left: -8 }} barGap={3} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="name" tick={TICK} axisLine={{ stroke: AXIS }} tickLine={false} interval={0} />
          <YAxis
            allowDecimals={false}
            domain={[0, unit === "%" ? 100 : niceTop(highest * 1.1)]}
            tickCount={5}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={(value: number) => `${describeCount(value)}${unit}`}
          />
          <Tooltip
            cursor={{ fill: "var(--color-admin-raised)" }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as ({ name: string; key: string; notes?: ColumnCategory["notes"] } & Record<string, unknown>) | undefined;
              if (!active || !row) return null;
              return (
                <TooltipBox
                  title={row.name}
                  rows={[
                    ...series.map((one) => ({ name: one.label, value: format(numeric(row[one.key])), color: one.color })),
                    ...(stacked ? [{ name: "in all", value: format(total(row.key)) }] : []),
                    ...(row.notes ?? []),
                  ]}
                />
              );
            }}
          />
          {series.map((one, index) => {
            const top = index === series.length - 1;
            return (
              <Bar
                key={one.key}
                dataKey={one.key}
                name={one.label}
                fill={one.color}
                stackId={stacked ? "stack" : undefined}
                // A gap between stacked colours, so they never rely on hue alone.
                stroke={stacked ? CARD : undefined}
                strokeWidth={stacked ? 2 : undefined}
                maxBarSize={48}
                radius={!stacked || top ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              >
                {categories.map((category) => (
                  <Cell key={category.key} fillOpacity={category.dimmed ? 0.35 : 1} />
                ))}
                {(!stacked || top) && <LabelList dataKey={one.key} content={tipLabel(top)} />}
              </Bar>
            );
          })}
        </BarChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={title}
        columns={["", ...series.map((one) => one.label), ...(stacked ? ["In all"] : [])]}
        rows={categories.map((category) => [
          category.label,
          ...series.map((one) => format(values[category.key]?.[one.key] ?? null)),
          ...(stacked ? [format(total(category.key))] : []),
        ])}
      />
    </figure>
  );
}

// --- Pie (the Notifications page: where everyone stands) --------------------------

// The slices' colours, in their fixed order. The last is a neutral grey, for
// the people who haven't said.
const SLICE_COLOURS = [SERIES.blue, SERIES.orange, SERIES.aqua, TEXT_2];

// Up to four parts of a whole. Every slice's count and percentage is written
// beside it, the empty ones included, so nothing depends on colour or hover.
export function PieChart({ title, slices }: { title: string; slices: { label: string; count: number; percent: number }[] }) {
  const data = slices.map((slice, index) => ({ ...slice, color: SLICE_COLOURS[index % SLICE_COLOURS.length] }));
  const empty = data.every((slice) => slice.count === 0);

  return (
    <figure className="flex flex-wrap items-center gap-x-8 gap-y-4">
      <figcaption className="sr-only">{title}</figcaption>
      <div className="min-w-56 flex-1" aria-hidden={!empty}>
        <ChartFrame height={240} empty={empty} emptyText="No accounts yet">
          <PieFrame accessibilityLayer={false}>
            <Tooltip
              isAnimationActive={false}
              content={({ active, payload }) => {
                const slice = payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!active || !slice) return null;
                return <TooltipBox title={slice.label} rows={[{ name: `of everyone (${slice.percent}%)`, value: describeCount(slice.count), color: slice.color }]} />;
              }}
            />
            <Pie data={data} dataKey="count" nameKey="label" outerRadius="95%" startAngle={90} endAngle={-270} stroke={CARD} strokeWidth={2} isAnimationActive={false}>
              {data.map((slice) => (
                <Cell key={slice.label} fill={slice.color} />
              ))}
            </Pie>
          </PieFrame>
        </ChartFrame>
      </div>
      <ul className="grid min-w-56 flex-1 gap-2 text-sm">
        {data.map((slice) => (
          <li key={slice.label} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[2px]" style={{ background: slice.color }} />
            <span className="flex-1 text-admin-text-2">{slice.label}</span>
            <span className="font-semibold tabular-nums">{describeCount(slice.count)}</span>
            <span className="w-11 text-right text-admin-text-2 tabular-nums">{`${slice.percent}%`}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

// --- Opened vs answered, hour by hour (one Midweek Mix prompt) --------------------

export type MixTimelinePoint = { hour: string; opened: number; answered: number; openedNotAnswered: number };

const HOUR_LABEL = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "numeric", hour12: true, timeZone: "Australia/Brisbane" });

const TIMELINE_LINES = [
  { key: "opened", label: "Opened so far", color: SERIES.blue },
  { key: "answered", label: "Answered so far", color: SERIES.orange },
] as const;

// Two running totals through a prompt's open period, in Brisbane hours: the
// gap between the lines is people who opened it but haven't answered.
export function MixTimelineChart({
  title,
  points,
  emptyText,
  height = 280,
}: {
  title: string;
  points: MixTimelinePoint[];
  emptyText: string;
  height?: number;
}) {
  const most = Math.max(0, ...points.map((point) => point.opened));
  const label = (hour: string) => HOUR_LABEL.format(Date.parse(hour));

  return (
    <figure>
      <Legend items={TIMELINE_LINES.map((line) => ({ label: line.label, color: line.color, shape: "line" as const }))} />
      <ChartFrame height={height} empty={most === 0} emptyText={emptyText}>
        <LineChart data={points} margin={{ top: 12, right: 16, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="hour"
            tickFormatter={label}
            tick={TICK}
            axisLine={{ stroke: AXIS }}
            tickLine={false}
            minTickGap={32}
            interval="preserveStartEnd"
          />
          <YAxis
            allowDecimals={false}
            domain={[0, niceTop(most * 1.1)]}
            tickCount={5}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={describeCount}
          />
          <Tooltip
            cursor={{ stroke: AXIS, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as MixTimelinePoint | undefined;
              if (!active || !point) return null;
              return (
                <TooltipBox
                  title={label(point.hour)}
                  rows={[
                    ...TIMELINE_LINES.map((line) => ({ name: line.label.toLowerCase(), value: describeCount(point[line.key]), color: line.color })),
                    { name: "opened but not answered", value: describeCount(point.openedNotAnswered) },
                  ]}
                />
              );
            }}
          />
          {TIMELINE_LINES.map((line) => (
            <Line
              key={line.key}
              type="stepAfter"
              dataKey={line.key}
              name={line.label}
              stroke={line.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: CARD, strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={`${title}, hour by hour`}
        columns={["Hour", "Opened so far", "Answered so far", "Opened but not answered"]}
        rows={points.map((point) => [label(point.hour), point.opened, point.answered, point.openedNotAnswered])}
      />
    </figure>
  );
}

// --- Weekly rate (the Overview: people as columns, a percentage as a line) --------

export type WeeklyRatePoint = { key: string; label: string; count: number; outOf: number; percent: number | null };

// One column per revealed week for how many people, against the left-hand
// axis, and a line for the percentage they make up, against the right-hand
// one (always 0 to 100%). A week with nobody to measure is a gap in the line.
// The latest percentage is written beside its point.
export function WeeklyRateChart({
  title,
  countLabel,
  rateLabel,
  weeks,
  emptyText,
}: {
  title: string;
  countLabel: string;
  rateLabel: string;
  weeks: WeeklyRatePoint[];
  emptyText: string;
}) {
  const percent = (value: number | null) => (value === null ? "–" : `${value}%`);
  const share = (week: WeeklyRatePoint) => `${describeCount(week.count)} of ${describeCount(week.outOf)}`;
  const highest = Math.max(0, ...weeks.map((week) => week.count));
  const last = weeks.length - 1;

  function LatestRate(props: LabelProps) {
    const { index, x, y, value } = props;
    const number = numeric(value);
    if (number === null || index !== last) return null;
    // Outlined in the card's colour, so it reads over a column too.
    return (
      <text x={Number(x)} y={Number(y) - 10} textAnchor="middle" fill={TEXT} stroke={CARD} strokeWidth={4} paintOrder="stroke" {...LABEL_FONT}>
        {percent(number)}
      </text>
    );
  }

  return (
    <figure>
      <Legend
        items={[
          { label: countLabel, color: SERIES.blue, shape: "box" },
          { label: rateLabel, color: SERIES.orange, shape: "line" },
        ]}
      />
      <ChartFrame height={280} empty={weeks.length === 0} emptyText={emptyText}>
        <ComposedChart data={weeks} margin={{ top: 24, right: 0, bottom: 0, left: -8 }} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="label"
            tick={TICK}
            axisLine={{ stroke: AXIS }}
            tickLine={false}
            minTickGap={12}
            interval="preserveStartEnd"
          />
          <YAxis
            allowDecimals={false}
            domain={[0, niceTop(highest * 1.1)]}
            tickCount={5}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={describeCount}
          />
          <YAxis
            yAxisId="rate"
            orientation="right"
            domain={[0, 100]}
            tickCount={5}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={percent}
          />
          <Tooltip
            cursor={{ fill: "var(--color-admin-raised)" }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const week = payload?.[0]?.payload as WeeklyRatePoint | undefined;
              if (!active || !week) return null;
              return (
                <TooltipBox
                  title={week.label}
                  rows={[
                    { name: countLabel, value: describeCount(week.count), color: SERIES.blue },
                    { name: rateLabel, value: percent(week.percent), color: SERIES.orange },
                    { name: "people", value: share(week) },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="count" name={countLabel} fill={SERIES.blue} maxBarSize={48} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line
            yAxisId="rate"
            type="linear"
            dataKey="percent"
            name={rateLabel}
            stroke={SERIES.orange}
            strokeWidth={2}
            connectNulls={false}
            dot={{ r: 4, stroke: CARD, strokeWidth: 2, fill: SERIES.orange }}
            activeDot={{ r: 5, stroke: CARD, strokeWidth: 2, fill: SERIES.orange }}
            isAnimationActive={false}
          >
            <LabelList dataKey="percent" content={LatestRate} />
          </Line>
        </ComposedChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={title}
        columns={["Week", countLabel, rateLabel, "Out of"]}
        rows={weeks.map((week) => [week.label, describeCount(week.count), percent(week.percent), share(week)])}
      />
    </figure>
  );
}
