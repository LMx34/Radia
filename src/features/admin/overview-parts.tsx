import type { ReactNode } from "react";
import { DailyLineChart, WeeklyRateChart, type DailyPoint } from "./charts";
import { describeCount, describeRevealDay } from "./format";
import { orNothing, percentOf } from "./numbers";
import { changeAgainst, completeWeeks } from "./overview";
import type { WeekShare } from "./retention";
import { KpiCard, Panel } from "./ui";

// The Overview's repeating parts. A new daily metric is one WeeklyTotalCard
// and one DailyPanel on the page.

// A KPI card for something counted each day: the last 7 complete days (to
// yesterday, so a morning's partial count never shows as a drop) against the
// 7 before them, with the whole period as its trend.
export function WeeklyTotalCard({
  name,
  trendName = name,
  days,
  period,
  detail,
  missingDaysAreZero = false,
}: {
  name: string; // e.g. "Playbacks"
  trendName?: string; // what the trend counts per day, if it reads differently
  days: number[]; // one count per day, ending with today
  period: string; // e.g. "the last 30 days"
  detail: ReactNode;
  // Counts days before the first as 0, so the card shows a number rather than
  // "–" in its first fortnight.
  missingDaysAreZero?: boolean;
}) {
  const { latest, before } = completeWeeks(days, missingDaysAreZero);
  return (
    <KpiCard
      label={`${name} · last 7 days`}
      value={orNothing(latest, describeCount)}
      unit="to yesterday"
      change={changeAgainst(latest, before, `vs the 7 days before (${orNothing(before, describeCount)})`)}
      detail={detail}
      trend={{ values: days, label: `${trendName} per day over ${period}` }}
    />
  );
}

// A panel with a chart of one value per day.
export function DailyPanel({
  title,
  subtitle,
  valueName,
  days,
  emptyText,
}: {
  title: string;
  subtitle: ReactNode;
  valueName: string;
  days: DailyPoint[];
  emptyText: string;
}) {
  return (
    <Panel title={title} subtitle={subtitle}>
      <DailyLineChart title={title} valueName={valueName} emptyText={emptyText} days={days} />
    </Panel>
  );
}

// A panel with a chart of how many people, and the share they make up, for
// each revealed week.
export function WeeklyPanel({
  title,
  subtitle,
  countLabel,
  rateLabel,
  weeks,
  emptyText,
}: {
  title: string;
  subtitle: ReactNode;
  countLabel: string;
  rateLabel: string;
  weeks: WeekShare[];
  emptyText: string;
}) {
  const points = weeks.map(({ revealAt, count, outOf }) => ({
    key: String(revealAt),
    label: describeRevealDay(revealAt),
    count,
    outOf,
    percent: percentOf(count, outOf),
  }));
  return (
    <Panel title={title} subtitle={subtitle}>
      <WeeklyRateChart title={title} countLabel={countLabel} rateLabel={rateLabel} weeks={points} emptyText={emptyText} />
    </Panel>
  );
}
