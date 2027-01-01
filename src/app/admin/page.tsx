import { Suspense } from "react";
import Link from "next/link";
import { GOLDEN_RECORD_FROM } from "@/config";
import { requireAdmin } from "@/features/admin/access";
import { describeChurnChange } from "@/features/admin/churn";
import { CohortTable } from "@/features/admin/cohort-table";
import {
  CHART_WEEKS,
  loadGoldenRecords,
  loadOverview,
  loadRetention,
  loadUsageHeatmap,
  parseActivityRange,
  type ActivityRange,
  type GoldenRecords,
  type Overview,
  type Retention,
  type UsageHeatmap,
} from "@/features/admin/data";
import { WEEK_MS } from "@/features/admin/dates";
import { describeCount, describeRevealDay } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describePercent, orNothing, percentOf, sum } from "@/features/admin/numbers";
import { changeAgainst, completeWeeks, type ChangeTone } from "@/features/admin/overview";
import { DailyPanel, WeeklyPanel, WeeklyTotalCard } from "@/features/admin/overview-parts";
import { PERFORMANCE_AREAS } from "@/features/admin/performance";
import { PeriodLinks } from "@/features/admin/period-links";
import { LATENCY_ACTION_NAMES, RatingBadge } from "@/features/admin/rating";
import { LatencyScoreCard } from "@/features/admin/score-card";
import { CARD_GRID, KpiCard, LoadFailed, LoadingBlock, Meter, PageHeader, Panel, PANEL_GRID } from "@/features/admin/ui";
import { UsageHeatmapPanel } from "@/features/admin/usage-heatmap";
import { describeRevealTime } from "@/features/reveal/times";

// The admin centre's Overview: KPI cards (users, who has picked this week,
// daily active users, preview playbacks), the weekly and daily charts, when
// people use Radia, picks by join week, and how fast Radia feels (admins only, checked here and in the layout).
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
  const [overview, retention, heatmap, goldenRecords] = await Promise.all([
    loadOrNull(() => loadOverview(range)),
    loadOrNull(() => loadRetention(range)),
    loadOrNull(() => loadUsageHeatmap(range)),
    loadOrNull(() => loadGoldenRecords(range)),
  ]);
  // Nothing about golden records until their first reveal.
  const goldenStarted = overview !== null && overview.churn.revealAt >= Date.parse(GOLDEN_RECORD_FROM);

  return (
    <>
      <PageHeader title="Overview" subtitle={<>Daily charts cover {RANGE_WORDS[range]}, in Brisbane days.</>}>
        <PeriodLinks path="/admin" param="range" choices={RANGES} current={range} />
      </PageHeader>
      {overview ? (
        <>
          <Cards overview={overview} goldenRecords={goldenStarted ? goldenRecords : null} period={RANGE_WORDS[range]} />
          <Charts
            overview={overview}
            retention={retention}
            heatmap={heatmap}
            goldenRecords={goldenStarted ? (goldenRecords ?? "failed") : null}
            range={range}
          />
          <Latency latency={overview.latency} />
        </>
      ) : (
        <LoadFailed what="the overview" />
      )}
    </>
  );
}

// --- KPI cards ----------------------------------------------------------------------

function Cards({
  overview,
  goldenRecords,
  period,
}: {
  overview: Overview;
  goldenRecords: GoldenRecords | null;
  period: string;
}) {
  const { totals, activity, thisWeek, lastWeek, pickHistory, playbacks, spotifyOpens, suggestionFriends, gifComments, churn } = overview;
  const thisPercent = percentOf(thisWeek.picked, thisWeek.eligible);
  const lastPercent = percentOf(lastWeek.picked, lastWeek.eligible);
  const pickTrend = [...pickHistory.map((week) => week.percent), thisPercent].filter((value): value is number => value !== null);
  const pickChange = changeAgainst(thisPercent, lastPercent, `so far, vs last week’s final ${lastPercent}%`, " pts");
  const signUpTone: ChangeTone =
    totals.newUsers7d > totals.newUsersPrevious7d ? "better" : totals.newUsers7d < totals.newUsersPrevious7d ? "worse" : "neutral";

  // Complete days only: yesterday against the same weekday a week earlier,
  // so a morning's partial count never shows as a drop.
  const activeUsers = activity.map((day) => day.activeUsers);
  const today = activeUsers.at(-1) ?? 0;
  const yesterday = activeUsers.at(-2) ?? null;
  const weekBefore = activeUsers.at(-9) ?? null;
  const averageActive = activeUsers.length ? sum(activeUsers) / activeUsers.length : 0;
  const requestsLastWeek = completeWeeks(suggestionFriends.daily.map((day) => day.requests), true).latest ?? 0;

  return (
    <div className={CARD_GRID}>
      <KpiCard
        label="Total users"
        value={describeCount(totals.totalUsers)}
        change={{
          text: `${totals.newUsers7d} new`,
          tone: signUpTone,
          against: `in the last 7 days, vs ${totals.newUsersPrevious7d} the 7 days before`,
        }}
        detail={`${totals.newUsers30d} new in the last 30 days`}
        trend={{ values: totals.running, label: `Accounts at the end of each day over ${period}` }}
      />

      <KpiCard
        label="Picked this week"
        value={describePercent(thisPercent)}
        unit={`${thisWeek.picked} of ${thisWeek.eligible}`}
        // Grey, not green or red: the week is still running, so it's
        // naturally behind last week's final figure.
        change={pickChange && { ...pickChange, tone: "neutral" }}
        detail={`For ${describeRevealTime(thisWeek.revealAt)}`}
        trend={{
          values: pickTrend,
          // Weeks nobody was eligible for are left out, so count what's shown.
          label: `Share who picked, week by week: ${pickTrend.length} ${pickTrend.length === 1 ? "week" : "weeks"}${thisPercent !== null ? ", ending with this week so far" : ""}`,
        }}
      >
        <Meter percent={thisPercent ?? 0} label="Share of users who have picked this week" />
      </KpiCard>

      <KpiCard
        label="Churned"
        value={orNothing(churn.everPicked === 0 ? null : churn.churned, describeCount)}
        unit={`of ${describeCount(churn.everPicked)}`}
        change={
          churn.everPicked === 0
            ? undefined
            : { ...describeChurnChange(churn.churned, churn.churnedWeekAgo), against: `vs a week ago (${describeCount(churn.churnedWeekAgo)})` }
        }
        detail={`${describeCount(churn.atRisk)} at risk · ${describeCount(churn.active)} active · ${describeCount(churn.cameBack)} came back · ${describeCount(churn.watchers)} still visiting`}
      />

      <KpiCard
        label="Daily active users"
        value={orNothing(yesterday, describeCount)}
        unit="yesterday"
        change={changeAgainst(yesterday, weekBefore, "vs the same day the week before")}
        detail={`${describeCount(today)} so far today · ${averageActive.toFixed(1)} a day over ${period}`}
        trend={{ values: activeUsers, label: `Daily active users over ${period}` }}
      />

      <WeeklyTotalCard
        name="Playbacks"
        days={playbacks.daily.map((day) => day.plays)}
        period={period}
        detail={`${describeCount(playbacks.thisMonth)} this month · ${describeCount(playbacks.lastMonth)} in all of last month`}
      />
      <WeeklyTotalCard
        name="Spotify opens"
        days={spotifyOpens.daily.map((day) => day.opens)}
        missingDaysAreZero
        period={period}
        detail={`${describeCount(spotifyOpens.thisMonth)} this month · ${describeCount(spotifyOpens.lastMonth)} in all of last month`}
      />
      {/* Friendships that began with "Add friend" on a suggestion, counted on
          the day they were accepted. */}
      <WeeklyTotalCard
        name="Friends via suggestions"
        trendName="Friends added via suggestions"
        days={suggestionFriends.daily.map((day) => day.accepted)}
        missingDaysAreZero
        period={period}
        detail={`${describeCount(requestsLastWeek)} requests sent in the same 7 days · ${describeCount(suggestionFriends.totalAccepted)} of ${describeCount(suggestionFriends.totalRequests)} accepted all time`}
      />

      {/* Lewis, 21 December 2026: this one's last 7 days include today, so it says so. */}
      <KpiCard
        label="GIF comments · last 7 days"
        value={describeCount(gifComments.lastWeek)}
        unit="to today"
        detail={`${describeCount(gifComments.total)} all time · Feed and Midweek Mix, replies included`}
        trend={{ values: gifComments.daily.map((day) => day.gifComments), label: `GIF comments per day over ${period}` }}
      />

      {goldenRecords && <GoldenRecordCards goldenRecords={goldenRecords} latestReveal={overview.churn.revealAt} period={period} />}
    </div>
  );
}

// Golden records: who gave one this week, out of those who could (they'd a
// connection's song to choose), and how many were given.
function GoldenRecordCards({
  goldenRecords,
  latestReveal,
  period,
}: {
  goldenRecords: GoldenRecords;
  latestReveal: number;
  period: string;
}) {
  const { weeks, daily, thisMonth, lastMonth } = goldenRecords;
  const weekOf = (revealAt: number) => weeks.find((week) => week.revealAt === revealAt) ?? { count: 0, outOf: 0 };
  const thisWeek = weekOf(latestReveal);
  const lastWeek = weekOf(latestReveal - WEEK_MS);
  const thisPercent = percentOf(thisWeek.count, thisWeek.outOf);
  const lastPercent = percentOf(lastWeek.count, lastWeek.outOf);
  const change = changeAgainst(thisPercent, lastPercent, `so far, vs last week’s final ${lastPercent}%`, " pts");
  return (
    <>
      <KpiCard
        label="Gave a golden record this week"
        value={describePercent(thisPercent)}
        unit={`${thisWeek.count} of ${thisWeek.outOf}`}
        // Grey, as the week is still running (see "Picked this week").
        change={change && { ...change, tone: "neutral" }}
        detail="Of the people who had a song they could choose"
        trend={{
          values: weeks.map((week) => percentOf(week.count, week.outOf) ?? 0),
          label: `Share who gave a golden record, week by week over ${period}`,
        }}
      >
        <Meter percent={thisPercent ?? 0} label="Share of people who have given a golden record this week" />
      </KpiCard>
      <WeeklyTotalCard
        name="Golden records given"
        days={daily.map((day) => day.goldenRecords)}
        missingDaysAreZero
        period={period}
        detail={`${describeCount(thisMonth)} this month · ${describeCount(lastMonth)} in all of last month`}
      />
    </>
  );
}

// --- Charts ---------------------------------------------------------------------------

function Charts({
  overview,
  retention,
  heatmap,
  goldenRecords,
  range,
}: {
  overview: Overview;
  retention: Retention | null;
  heatmap: UsageHeatmap | null;
  goldenRecords: GoldenRecords | "failed" | null; // null: not started yet
  range: ActivityRange;
}) {
  const { activity, weeklyPicks, playbacks, spotifyOpens, suggestionFriends, gifComments } = overview;
  const weeksShown = `revealed weeks over ${RANGE_WORDS[range]}${range === "all" ? `, the last ${CHART_WEEKS} at most` : ""}`;
  const totalOver = (values: number[]) => `${describeCount(sum(values))} over ${RANGE_WORDS[range]}`;

  return (
    <>
      <div className={PANEL_GRID}>
        <DailyPanel
          title="Daily active users"
          subtitle="People who opened Radia each day"
          valueName="active users"
          emptyText="No visits recorded yet"
          days={activity.map((day) => ({ day: day.day, value: day.activeUsers, details: [{ name: "visits", value: day.visits }] }))}
        />
        <WeeklyPanel
          title="Submission rate per week"
          subtitle={`How many people picked, and the share of the accounts that existed at each Sunday reveal · ${weeksShown}`}
          countLabel="People who picked"
          rateLabel="Submission rate"
          weeks={weeklyPicks.map((week) => ({ revealAt: week.revealAt, count: week.picked, outOf: week.eligible }))}
          emptyText="No reveals in this period yet"
        />
        {retention ? (
          <>
            <WeeklyPanel
              title="Last week’s pickers who picked again"
              subtitle={`Of the people who picked the week before, how many picked again · ${weeksShown}`}
              countLabel="Picked again"
              rateLabel="Share of last week’s pickers"
              weeks={retention.pickedAgain}
              emptyText="Nobody has had the chance to pick twice yet"
            />
            <WeeklyPanel
              title="New accounts that picked in their first reveal"
              subtitle={`Of the accounts made in the week before each reveal, how many picked for it · ${weeksShown}`}
              countLabel="New accounts that picked"
              rateLabel="Share of new accounts"
              weeks={retention.firstPicks}
              emptyText="No new accounts in this period"
            />
            <WeeklyPanel
              title="Reveal open rate"
              subtitle={`Of the people who picked, how many opened the Feed within 24 hours of the reveal${
                retention.opensTrackedSince === null
                  ? ""
                  : ` · tracking began with the first reveal after ${describeRevealDay(retention.opensTrackedSince)}`
              }`}
              countLabel="Pickers who opened it"
              rateLabel="Open rate"
              weeks={retention.revealOpens}
              emptyText="No fully tracked reveals yet"
            />
          </>
        ) : (
          <LoadFailed what="the retention figures" />
        )}
        <DailyPanel
          title="Playbacks per day"
          subtitle={`Song previews played · ${totalOver(playbacks.daily.map((day) => day.plays))}`}
          valueName="playbacks"
          emptyText="No playbacks recorded yet"
          days={playbacks.daily.map((day) => ({ day: day.day, value: day.plays }))}
        />
        <DailyPanel
          title="Spotify opens per day"
          subtitle={`“Open in Spotify” taps on posts · ${totalOver(spotifyOpens.daily.map((day) => day.opens))}`}
          valueName="Spotify opens"
          emptyText="No Spotify opens recorded yet"
          days={spotifyOpens.daily.map((day) => ({ day: day.day, value: day.opens }))}
        />
        <DailyPanel
          title="Friends via suggestions per day"
          subtitle={`Friend requests from “People you might know” that were accepted · ${totalOver(suggestionFriends.daily.map((day) => day.accepted))}`}
          valueName="friends added"
          emptyText="No friends added via suggestions yet"
          days={suggestionFriends.daily.map((day) => ({
            day: day.day,
            value: day.accepted,
            details: [{ name: "requests sent", value: day.requests }],
          }))}
        />
        <DailyPanel
          title="GIF comments per day"
          subtitle={`GIF comments and replies, Feed and Midweek Mix · ${totalOver(gifComments.daily.map((day) => day.gifComments))}`}
          valueName="GIF comments"
          emptyText="No GIF comments yet"
          days={gifComments.daily.map((day) => ({ day: day.day, value: day.gifComments }))}
        />
        {goldenRecords === "failed" && <LoadFailed what="the golden record figures" />}
        {goldenRecords !== null && goldenRecords !== "failed" && (
          <>
            <WeeklyPanel
              title="Golden record rate per week"
              subtitle={`How many people gave one, and the share of those who had a song they could choose · ${weeksShown}`}
              countLabel="People who gave one"
              rateLabel="Share who gave one"
              weeks={goldenRecords.weeks}
              emptyText="No golden records in this period yet"
            />
            <DailyPanel
              title="Golden records per day"
              subtitle={`Golden records given, by the day they were first given · ${totalOver(goldenRecords.daily.map((day) => day.goldenRecords))}`}
              valueName="golden records"
              emptyText="No golden records yet"
              days={goldenRecords.daily.map((day) => ({ day: day.day, value: day.goldenRecords }))}
            />
          </>
        )}
      </div>

      {heatmap ? (
        <UsageHeatmapPanel heatmap={heatmap} period={RANGE_WORDS[range]} />
      ) : (
        <div className="mt-4">
          <LoadFailed what="the usage heatmap" />
        </div>
      )}

      {retention && (
        <Panel
          className="mt-4"
          title="Picks by join week"
          subtitle={`The share of each week’s new accounts that picked in each week since. Week 1 is their first reveal · always the latest ${CHART_WEEKS} join weeks at most, whatever the period above`}
        >
          <CohortTable cohorts={retention.cohorts} />
        </Panel>
      )}
    </>
  );
}

// --- Latency --------------------------------------------------------------------------

function Latency({ latency }: { latency: Overview["latency"] }) {
  return (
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
      <div className={CARD_GRID}>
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
  );
}
