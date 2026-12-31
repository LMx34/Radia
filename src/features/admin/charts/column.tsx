"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import { describeCount } from "../format";
import { orNothing, sum } from "../numbers";
import {
  BAR_TOOLTIP,
  CARD,
  ChartFrame,
  COUNT_AXIS,
  countRange,
  LABEL_FONT,
  Legend,
  NAME_AXIS,
  numeric,
  PERCENT_RANGE,
  ROW_LINES,
  ScreenReaderTable,
  STILL,
  TEXT,
  TEXT_2,
  tooltipOf,
  type BarSeries,
} from "./parts";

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
  const format = (value: number | null) => orNothing(value, (number) => `${describeCount(number)}${unit}`);
  const data = categories.map((category) => ({ name: category.label, key: category.key, notes: category.notes, ...values[category.key] }));
  const total = (key: string) => sum(series.map((one) => values[key]?.[one.key] ?? 0));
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
          <CartesianGrid {...ROW_LINES} />
          <XAxis {...NAME_AXIS} dataKey="name" interval={0} />
          <YAxis
            {...COUNT_AXIS}
            domain={unit === "%" ? PERCENT_RANGE : countRange(highest)}
            tickFormatter={(value: number) => `${describeCount(value)}${unit}`}
          />
          <Tooltip
            {...BAR_TOOLTIP}
            content={tooltipOf<{ name: string; key: string; notes?: ColumnCategory["notes"] } & Record<string, unknown>>((row) => ({
              title: row.name,
              rows: [
                ...series.map((one) => ({ name: one.label, value: format(numeric(row[one.key])), color: one.color })),
                ...(stacked ? [{ name: "in all", value: format(total(row.key)) }] : []),
                ...(row.notes ?? []),
              ],
            }))}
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
                {...STILL}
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
