"use client";

import { CartesianGrid, LabelList, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import { describeCount, describeDay, describeMs, niceTicks, niceTop, P50_P95 } from "../format";
import {
  ACTIVE_DOT,
  ChartFrame,
  DASHED,
  LABEL_FONT,
  Legend,
  LINE_TOOLTIP,
  MarkedDot,
  numeric,
  referenceLabel,
  ROW_LINES,
  ScreenReaderTable,
  STILL,
  TEXT,
  TEXT_2,
  TIME_AXIS,
  tooltipOf,
  VALUE_AXIS,
  type DotProps,
} from "./parts";

export type LatencyDay = { day: string; p50: number | null; p95: number | null; samples: number };

// Days whose value has no neighbour to join get a dot, so they still show.
function loneDot(values: (number | null)[], color: string) {
  const alone = (index: number) => values[index] !== null && (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null;
  return function LoneDot({ cx, cy, index = 0 }: DotProps) {
    return <MarkedDot key={index} cx={cx} cy={cy} color={color} shown={alone(index)} />;
  };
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
          ...P50_P95.map((line) => ({ label: line.label, color: line.color, shape: "line" as const })),
          { label: `Target (${describeMs(targetMs)})`, color: TEXT_2, shape: "dash" },
        ]}
      />
      <ChartFrame height={height} empty={!anything} emptyText="No timings in this period">
        <LineChart data={days} margin={{ top: 12, right: 56, bottom: 0, left: -4 }}>
          <CartesianGrid {...ROW_LINES} />
          <XAxis {...TIME_AXIS} dataKey="day" tickFormatter={(day: string) => describeDay(day)} minTickGap={24} />
          <YAxis
            {...VALUE_AXIS}
            domain={[0, niceTop(highest * 1.05)]}
            ticks={niceTicks(highest * 1.05)}
            width={52}
            tickFormatter={(value: number) => (value === 0 ? "0" : describeMs(value))}
          />
          <Tooltip
            {...LINE_TOOLTIP}
            content={tooltipOf<LatencyDay>((day) => ({
              title: describeDay(day.day, true),
              rows: [
                ...P50_P95.map((line) => ({ name: line.label, value: describeMs(day[line.key]), color: line.color })),
                { name: "target", value: describeMs(targetMs) },
                { name: day.samples === 1 ? "timing" : "timings", value: describeCount(day.samples) },
              ],
            }))}
          />
          <ReferenceLine y={targetMs} {...DASHED} label={referenceLabel("Target")} />
          {P50_P95.map((line) => (
            <Line
              key={line.key}
              dataKey={line.key}
              name={line.label}
              stroke={line.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={loneDot(days.map((day) => day[line.key]), line.color)}
              activeDot={ACTIVE_DOT}
              connectNulls={false}
              {...STILL}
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
