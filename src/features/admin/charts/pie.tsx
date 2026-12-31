"use client";

import { Cell, Pie, PieChart as PieFrame, Tooltip } from "recharts";
import { describeCount, SERIES } from "../format";
import {
  CARD,
  ChartFrame,
  STILL,
  TEXT_2,
  tooltipOf,
} from "./parts";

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
              {...STILL}
              content={tooltipOf<(typeof data)[number]>((slice) => ({
                title: slice.label,
                rows: [{ name: `of everyone (${slice.percent}%)`, value: describeCount(slice.count), color: slice.color }],
              }))}
            />
            <Pie data={data} dataKey="count" nameKey="label" outerRadius="95%" startAngle={90} endAngle={-270} stroke={CARD} strokeWidth={2} {...STILL}>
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
