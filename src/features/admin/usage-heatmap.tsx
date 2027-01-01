"use client";

import { useState } from "react";
import type { UsageHeatmap } from "./data";
import { describeCount, describeDay } from "./format";
import { FIELD, Panel } from "./ui";

// What the heatmap is showing (also the dropdown's option values).
export type HeatmapView = "visits" | "picks" | "mix";

const VIEWS: Record<HeatmapView, { label: string; counts: string; empty: string }> = {
  visits: {
    label: "Visits",
    counts: "Different people who opened Radia in each hour, Brisbane time",
    empty: "No visits recorded yet",
  },
  picks: {
    label: "Song picks",
    counts: "Different people who first picked their song of the week in each hour, Brisbane time, revealed weeks only",
    empty: "No song picks in this period",
  },
  mix: {
    label: "Midweek Mix picks",
    counts: "Different people who answered the Midweek Mix in each hour, Brisbane time",
    empty: "No Midweek Mix picks in this period",
  },
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// The strongest a cell's blue gets (the busiest cell), so the number on it
// stays easy to read (over 5:1).
const STRONGEST = 55;

// An hour from 0 to 23 as "12am", "1am" … "11pm".
const describeHour = (hour: number) => `${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`;

// "When people use Radia": a dropdown for what to count, then the heatmap.
// All three views are already loaded, so switching happens in the browser.
export function UsageHeatmapPanel({
  heatmap,
  period,
  initialView = "visits",
}: {
  heatmap: UsageHeatmap;
  period: string; // the words after "over", e.g. "the last 30 days"
  initialView?: HeatmapView;
}) {
  const [view, setView] = useState(initialView);
  const { counts, empty } = VIEWS[view];
  const since = view === "visits" && heatmap.visitsSince ? ` · counting began ${describeDay(heatmap.visitsSince)}` : "";

  return (
    <Panel
      className="mt-4"
      title="When people use Radia"
      subtitle={`${counts} · over ${period}${since}`}
      action={
        <label className="flex items-center gap-2 text-sm text-admin-text-2">
          <span>Show</span>
          <select value={view} onChange={(event) => setView(event.target.value as HeatmapView)} className={`${FIELD} w-auto cursor-pointer`}>
            {Object.entries(VIEWS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <HeatmapTable people={heatmap[view]} empty={empty} />
    </Panel>
  );
}

// A column per day and a row per hour. Busier cells are a stronger blue,
// against the busiest one in this table. The columns share the width evenly,
// so all seven days fit on a phone.
function HeatmapTable({ people, empty }: { people: number[][]; empty: string }) {
  const busiest = Math.max(0, ...people.flat());
  if (busiest === 0) return <p className="py-6 text-center text-sm text-admin-text-2">{empty}</p>;

  return (
    <table className="w-full table-fixed border-separate border-spacing-0.5 text-center text-xs tabular-nums">
      <thead>
        <tr>
          <th scope="col" className="w-10">
            <span className="sr-only">Hour</span>
          </th>
          {DAYS.map((day) => (
            <th key={day} scope="col" className="pb-1 font-semibold text-admin-text-2">{day}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {people.map((row, hour) => (
          <tr key={hour}>
            <th scope="row" className="pr-1 text-right font-normal text-admin-text-2">{describeHour(hour)}</th>
            {row.map((count, day) =>
              count === 0 ? (
                <td key={day} className="py-1 text-admin-text-2">0</td>
              ) : (
                <td
                  key={day}
                  className="rounded-sm py-1"
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--color-admin-series-1) ${((count / busiest) * STRONGEST).toFixed(1)}%, transparent)`,
                  }}
                >
                  {describeCount(count)}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
