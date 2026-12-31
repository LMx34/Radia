"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import { describeCount, describeMs, niceTicks, niceTop } from "../format";
import { NOTHING } from "../numbers";
import {
  BAR_TOOLTIP,
  ChartFrame,
  COLUMN_LINES,
  DASHED,
  LABEL_FONT,
  Legend,
  NAME_AXIS,
  numeric,
  referenceLabel,
  ScreenReaderTable,
  STILL,
  TEXT,
  tooltipOf,
  VALUE_AXIS,
  type BarSeries,
} from "./parts";

export type BarRow = {
  name: string;
  values: Record<string, number | null>;
  notes?: { name: string; value: string }[]; // extra lines in the tooltip
};

// A count on a bar or an axis. Ticks between whole numbers stay blank.
function wholeCount(value: number | null): string {
  if (value === null) return NOTHING;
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
          <CartesianGrid {...COLUMN_LINES} />
          <XAxis
            {...VALUE_AXIS}
            type="number"
            domain={[0, niceTop(highest * 1.05)]}
            ticks={niceTicks(highest * 1.05)}
            tickFormatter={(value: number) => (value === 0 ? "0" : format(value))}
          />
          <YAxis
            {...NAME_AXIS}
            tick={{ ...NAME_AXIS.tick, fill: TEXT }}
            type="category"
            dataKey="name"
            width={labelWidth}
          />
          <Tooltip
            {...BAR_TOOLTIP}
            content={tooltipOf<{ name: string; notes?: BarRow["notes"] } & Record<string, unknown>>((row) => ({
              title: row.name,
              rows: [
                ...series.map((one) => ({ name: one.label, value: format(numeric(row[one.key])), color: one.color })),
                ...(targetMs !== undefined ? [{ name: "target", value: describeMs(targetMs) }] : []),
                ...(row.notes ?? []),
              ],
            }))}
          />
          {targetMs !== undefined && (
            <ReferenceLine x={targetMs} {...DASHED} label={{ ...referenceLabel(`Target ${describeMs(targetMs)}`), position: "top" }} />
          )}
          {series.map((one) => (
            <Bar key={one.key} dataKey={one.key} name={one.label} fill={one.color} barSize={barSize} radius={[0, 4, 4, 0]} {...STILL}>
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
