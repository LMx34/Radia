"use client";

import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { ZONE } from "../dates";
import { describeCount, SERIES } from "../format";
import {
  ACTIVE_DOT,
  ChartFrame,
  COUNT_AXIS,
  countRange,
  Legend,
  LINE_TOOLTIP,
  ROW_LINES,
  ScreenReaderTable,
  STILL,
  TIME_AXIS,
  tooltipOf,
} from "./parts";

export type MixTimelinePoint = { hour: string; opened: number; answered: number; openedNotAnswered: number };

const HOUR_LABEL = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "numeric", hour12: true, timeZone: ZONE });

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
          <CartesianGrid {...ROW_LINES} />
          <XAxis {...TIME_AXIS} dataKey="hour" tickFormatter={label} minTickGap={32} />
          <YAxis {...COUNT_AXIS} domain={countRange(most)} />
          <Tooltip
            {...LINE_TOOLTIP}
            content={tooltipOf<MixTimelinePoint>((point) => ({
              title: label(point.hour),
              rows: [
                ...TIMELINE_LINES.map((line) => ({ name: line.label.toLowerCase(), value: describeCount(point[line.key]), color: line.color })),
                { name: "opened but not answered", value: describeCount(point.openedNotAnswered) },
              ],
            }))}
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
              activeDot={ACTIVE_DOT}
              {...STILL}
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
