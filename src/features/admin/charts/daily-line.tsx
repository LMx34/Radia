"use client";

import { Area, AreaChart, CartesianGrid, LabelList, ReferenceLine, Tooltip, XAxis, YAxis, type LabelProps } from "recharts";
import { describeCount, describeDay, SERIES } from "../format";
import { sum } from "../numbers";
import {
  ACTIVE_DOT,
  ChartFrame,
  COUNT_AXIS,
  countRange,
  DASHED,
  LABEL_FONT,
  Legend,
  LINE_TOOLTIP,
  MarkedDot,
  numeric,
  ROW_LINES,
  ScreenReaderTable,
  STILL,
  TEXT,
  TEXT_2,
  TIME_AXIS,
  tooltipOf,
  type DotProps,
} from "./parts";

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
  const average = days.length ? sum(values) / days.length : 0;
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

  const dot = ({ cx, cy, index }: DotProps) => (
    <MarkedDot key={index} cx={cx} cy={cy} color={SERIES.blue} shown={labelled(index)} />
  );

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
          <CartesianGrid {...ROW_LINES} />
          <XAxis {...TIME_AXIS} dataKey="day" tickFormatter={(day: string) => describeDay(day)} minTickGap={24} />
          <YAxis {...COUNT_AXIS} domain={countRange(most)} />
          <Tooltip
            {...LINE_TOOLTIP}
            content={tooltipOf<DailyPoint>((day) => ({
              title: describeDay(day.day, true),
              rows: [
                { name: valueName, value: describeCount(day.value), color: SERIES.blue },
                ...(day.details ?? []).map((detail) => ({ name: detail.name, value: describeCount(detail.value) })),
              ],
            }))}
          />
          {most > 0 && <ReferenceLine y={average} {...DASHED} />}
          <Area
            type="linear"
            dataKey="value"
            name={valueName}
            stroke={SERIES.blue}
            strokeWidth={2}
            fill={SERIES.blue}
            fillOpacity={0.12}
            dot={dot}
            activeDot={{ ...ACTIVE_DOT, fill: SERIES.blue }}
            {...STILL}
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
