"use client";

import { Bar, CartesianGrid, ComposedChart, LabelList, Line, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import { describeCount, SERIES } from "../format";
import { describePercent } from "../numbers";
import {
  BAR_TOOLTIP,
  CARD,
  ChartFrame,
  COUNT_AXIS,
  countRange,
  LABEL_FONT,
  Legend,
  numeric,
  PERCENT_RANGE,
  ROW_LINES,
  ScreenReaderTable,
  STILL,
  TEXT,
  TIME_AXIS,
  tooltipOf,
  VALUE_AXIS,
} from "./parts";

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
        {describePercent(number)}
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
          <CartesianGrid {...ROW_LINES} />
          <XAxis {...TIME_AXIS} dataKey="label" minTickGap={12} />
          <YAxis {...COUNT_AXIS} domain={countRange(highest)} />
          <YAxis
            {...VALUE_AXIS}
            yAxisId="rate"
            orientation="right"
            domain={PERCENT_RANGE}
            tickCount={5}
            width={44}
            tickFormatter={describePercent}
          />
          <Tooltip
            {...BAR_TOOLTIP}
            content={tooltipOf<WeeklyRatePoint>((week) => ({
              title: week.label,
              rows: [
                { name: countLabel, value: describeCount(week.count), color: SERIES.blue },
                { name: rateLabel, value: describePercent(week.percent), color: SERIES.orange },
                { name: "people", value: share(week) },
              ],
            }))}
          />
          <Bar dataKey="count" name={countLabel} fill={SERIES.blue} maxBarSize={48} radius={[4, 4, 0, 0]} {...STILL} />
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
            {...STILL}
          >
            <LabelList dataKey="percent" content={LatestRate} />
          </Line>
        </ComposedChart>
      </ChartFrame>
      <ScreenReaderTable
        caption={title}
        columns={["Week", countLabel, rateLabel, "Out of"]}
        rows={weeks.map((week) => [week.label, describeCount(week.count), describePercent(week.percent), share(week)])}
      />
    </figure>
  );
}
