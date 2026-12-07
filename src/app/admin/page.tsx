import { Suspense } from "react";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/access";
import { DailyColumnChart } from "@/features/admin/charts";
import { loadOverview, parseActivityRange, type ActivityRange, type Overview } from "@/features/admin/data";
import { describeCount } from "@/features/admin/format";
import { describeChange, pickPercent } from "@/features/admin/overview";
import { PERFORMANCE_AREAS } from "@/features/admin/performance";
import { PeriodLinks } from "@/features/admin/period-links";
import { LATENCY_ACTION_NAMES, RatingBadge } from "@/features/admin/rating";
import { LatencyScoreCard } from "@/features/admin/score-card";
import { EmptyPanel, KpiCard, LoadingBlock, Meter, PageHeader, Panel } from "@/features/admin/ui";
import { describeRevealTime } from "@/features/reveal/times";

// The admin centre's Overview: KPI cards (users, who has picked this week,
// daily active users, preview playbacks), the daily charts, and how fast
// Radia feels (admins only, checked here and in the layout).
export default function AdminOverviewPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <OverviewContent searchParams={searchParams} />
    </Suspense>
  );
}

const RANGES: { value: ActivityRange; label: string }[] = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All time" },
];

const RANGE_WORDS: Record<ActivityRange, string> = {
  "30": "the last 30 days",
  "90": "the last 90 days",
  all: "all time",
};

async function OverviewContent({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  await requireAdmin();
  const range = parseActivityRange((await searchParams).range);
  const header = (
    <PageHeader title="Overview" subtitle={<>Daily charts cover {RANGE_WORDS[range]}, in Brisbane days.</>}>
      <PeriodLinks path="/admin" param="range" choices={RANGES} current={range} />
    </PageHeader>
  );

  let overview: Overview;
  try {
    overview = await loadOverview(range);
  } catch {
    return (
      <>
        {header}
        <EmptyPanel>Couldn’t load the overview. Please try again.</EmptyPanel>
      </>
    );
  }
  const { totals, activity, thisWeek, lastWeek, latency, playbacks } = overview;

  const activeUsers = activity.map((day) => day.activeUsers);
  const today = activeUsers.at(-1) ?? 0;
  const weekAgo = activeUsers.length >= 8 ? activeUsers[activeUsers.length - 8] : null;
  const averageActive = activeUsers.length ? activeUsers.reduce((sum, value) => sum + value, 0) / activeUsers.length : 0;
  const thisPercent = pickPercent(thisWeek.picked, thisWeek.eligible);
  const lastPercent = pickPercent(lastWeek.picked, lastWeek.eligible);
  const plays = playbacks.daily.map((day) => day.plays);
  const playsTotal = plays.reduce((sum, value) => sum + value, 0);

  return (
    <>
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total users"
          value={describeCount(totals.totalUsers)}
          change={
            totals.newUsers7d > 0
              ? { text: `▲ ${totals.newUsers7d}`, tone: "better", against: "new in the last 7 days" }
              : { text: "None", tone: "neutral", against: "new in the last 7 days" }
          }
          detail={`${totals.newUsers30d} new in the last 30 days`}
        />

        <KpiCard
          label="Picked this week"
          value={thisPercent === null ? "–" : `${thisPercent}%`}
          unit={`${thisWeek.picked} of ${thisWeek.eligible}`}
          change={
            thisPercent !== null && lastPercent !== null
              ? { ...describeChange(thisPercent - lastPercent, " pts"), against: `vs last week’s final ${lastPercent}%` }
              : undefined
          }
          detail={`So far, for ${describeRevealTime(thisWeek.revealAt)}`}
        >
          <Meter percent={thisPercent ?? 0} label="Share of users who have picked this week" />
        </KpiCard>

        <KpiCard
          label="Daily active users"
          value={describeCount(today)}
          unit="today"
          change={weekAgo !== null ? { ...describeChange(today - weekAgo), against: "vs the same day last week" } : undefined}
          detail={`${averageActive.toFixed(1)} a day on average over ${RANGE_WORDS[range]}`}
          trend={{ values: activeUsers, label: `Daily active users over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="Playbacks this month"
          value={describeCount(playbacks.thisMonth)}
          change={{
            ...describeChange(playbacks.thisMonth - playbacks.lastMonth),
            against: `vs all of last month (${describeCount(playbacks.lastMonth)})`,
          }}
          detail="Song previews played since the 1st"
          trend={{ values: plays, label: `Playbacks per day over ${RANGE_WORDS[range]}` }}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel
          title="Daily active users"
          subtitle="People who opened Radia each day"
        >
          <DailyColumnChart
            title="Daily active users"
            valueName="active users"
            emptyText="No visits recorded yet"
            days={activity.map((day) => ({
              day: day.day,
              value: day.activeUsers,
              details: [{ name: "visits", value: day.visits }],
            }))}
          />
        </Panel>
        <Panel
          title="Playbacks per day"
          subtitle={`Song previews played · ${describeCount(playsTotal)} over ${RANGE_WORDS[range]}`}
        >
          <DailyColumnChart
            title="Playbacks per day"
            valueName="playbacks"
            emptyText="No playbacks recorded yet"
            days={playbacks.daily.map((day) => ({ day: day.day, value: day.plays }))}
          />
        </Panel>
      </div>

      <Panel
        className="mt-4"
        title="Latency · last 7 days"
        subtitle="How long people wait for each key action. Excellent: 99% within the target. Good: 95%. Okay: 90%. Bad: fewer. The overall rating is the worst action’s."
        action={
          <div className="flex items-center gap-3">
            <span className="text-xs text-admin-text-2">Overall</span>
            <RatingBadge rating={latency.overall} />
            <Link
              href="/admin/performance"
              className="flex min-h-10 items-center rounded px-1 text-sm font-semibold text-admin-accent hover:underline focus-visible:outline-2 focus-visible:outline-admin-accent"
            >
              Performance details →
            </Link>
          </div>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {latency.actions.map((action) => {
            const area = PERFORMANCE_AREAS.find((one) => one.kind === action.kind);
            return (
              <LatencyScoreCard
                key={action.kind}
                title={LATENCY_ACTION_NAMES[action.kind]}
                href={area ? `/admin/performance#${area.id}` : "/admin/performance"}
                p95={action.p95}
                targetMs={action.targetMs}
                rating={action.rating}
                samples={action.samples}
                failures={action.failures}
              />
            );
          })}
        </div>
      </Panel>
    </>
  );
}
