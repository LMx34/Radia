import { Suspense } from "react";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/access";
import { DailyLineChart, WeeklyRateChart, type WeeklyRatePoint } from "@/features/admin/charts";
import { describeChurnChange } from "@/features/admin/churn";
import { CohortTable } from "@/features/admin/cohort-table";
import { CHART_WEEKS, loadOverview, loadRetention, parseActivityRange, type ActivityRange, type Overview, type Retention } from "@/features/admin/data";
import { describeCount, describeRevealDay } from "@/features/admin/format";
import { describeChange, pickPercent, sumWindow, type ChangeTone } from "@/features/admin/overview";
import { PERFORMANCE_AREAS } from "@/features/admin/performance";
import { PeriodLinks } from "@/features/admin/period-links";
import type { WeekShare } from "@/features/admin/retention";
import { LATENCY_ACTION_NAMES, RatingBadge } from "@/features/admin/rating";
import { LatencyScoreCard } from "@/features/admin/score-card";
import { EmptyPanel, KpiCard, LoadingBlock, Meter, PageHeader, Panel } from "@/features/admin/ui";
import { describeRevealTime } from "@/features/reveal/times";

// The admin centre's Overview: KPI cards (users, who has picked this week,
// daily active users, preview playbacks), the weekly and daily charts, picks
// by join week, and how fast Radia feels (admins only, checked here and in the layout).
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

// Weeks as a weekly chart shows them.
function ratePoints(weeks: WeekShare[]): WeeklyRatePoint[] {
  return weeks.map(({ revealAt, count, outOf }) => ({
    key: String(revealAt),
    label: describeRevealDay(revealAt),
    count,
    outOf,
    percent: pickPercent(count, outOf),
  }));
}

async function OverviewContent({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  await requireAdmin();
  const range = parseActivityRange((await searchParams).range);
  const header = (
    <PageHeader title="Overview" subtitle={<>Daily charts cover {RANGE_WORDS[range]}, in Brisbane days.</>}>
      <PeriodLinks path="/admin" param="range" choices={RANGES} current={range} />
    </PageHeader>
  );

  let overview: Overview;
  let retention: Retention | null; // null if it couldn't be loaded: the rest still shows
  try {
    [overview, retention] = await Promise.all([loadOverview(range), loadRetention(range).catch(() => null)]);
  } catch {
    return (
      <>
        {header}
        <EmptyPanel>Couldn’t load the overview. Please try again.</EmptyPanel>
      </>
    );
  }
  const { totals, activity, thisWeek, lastWeek, pickHistory, weeklyPicks, latency, playbacks, spotifyOpens, suggestionFriends, gifComments, churn } = overview;

  // Complete days only: yesterday against the same weekday a week earlier,
  // so a morning's partial count never shows as a drop.
  const activeUsers = activity.map((day) => day.activeUsers);
  const today = activeUsers.at(-1) ?? 0;
  const yesterday = activeUsers.length >= 2 ? activeUsers[activeUsers.length - 2] : null;
  const weekBefore = activeUsers.length >= 9 ? activeUsers[activeUsers.length - 9] : null;
  const averageActive = activeUsers.length ? activeUsers.reduce((sum, value) => sum + value, 0) / activeUsers.length : 0;
  const thisPercent = pickPercent(thisWeek.picked, thisWeek.eligible);
  const lastPercent = pickPercent(lastWeek.picked, lastWeek.eligible);
  const plays = playbacks.daily.map((day) => day.plays);
  // The last 7 complete days against the 7 before them.
  const playsLastWeek = sumWindow(plays, 1, 7);
  const playsWeekBefore = sumWindow(plays, 8, 7);
  const signUpTone: ChangeTone =
    totals.newUsers7d > totals.newUsersPrevious7d ? "better" : totals.newUsers7d < totals.newUsersPrevious7d ? "worse" : "neutral";
  const pickTrend = [...pickHistory.map((week) => week.percent), thisPercent].filter((value): value is number => value !== null);
  const playsTotal = plays.reduce((sum, value) => sum + value, 0);
  const opens = spotifyOpens.daily.map((day) => day.opens);
  // Days before the chart starts count as 0 (with "All", it starts at the
  // first open), so the card shows 0 rather than "–" in the first fortnight.
  const opensFortnight = [...Array<number>(Math.max(0, 15 - opens.length)).fill(0), ...opens];
  const opensLastWeek = sumWindow(opensFortnight, 1, 7);
  const opensWeekBefore = sumWindow(opensFortnight, 8, 7);
  const opensTotal = opens.reduce((sum, value) => sum + value, 0);
  // Friendships that began with "Add friend" on a suggestion, counted on the
  // day they were accepted; days before tracking began count as 0, as above.
  const accepted = suggestionFriends.daily.map((day) => day.accepted);
  const requests = suggestionFriends.daily.map((day) => day.requests);
  const padding = (values: number[]) => Array<number>(Math.max(0, 15 - values.length)).fill(0);
  const acceptedFortnight = [...padding(accepted), ...accepted];
  const requestsFortnight = [...padding(requests), ...requests];
  const acceptedLastWeek = sumWindow(acceptedFortnight, 1, 7);
  const acceptedWeekBefore = sumWindow(acceptedFortnight, 8, 7);
  const requestsLastWeek = sumWindow(requestsFortnight, 1, 7) ?? 0;
  const acceptedTotal = accepted.reduce((sum, value) => sum + value, 0);
  // GIF comments and replies (Lewis, 21 December 2026): the last 7 days
  // include today, so the card says so.
  const gifs = gifComments.daily.map((day) => day.gifComments);
  const gifsOverRange = gifs.reduce((sum, value) => sum + value, 0);

  const weeksShown = `revealed weeks over ${RANGE_WORDS[range]}${range === "all" ? `, the last ${CHART_WEEKS} at most` : ""}`;

  return (
    <>
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total users"
          value={describeCount(totals.totalUsers)}
          change={{
            text: `${totals.newUsers7d} new`,
            tone: signUpTone,
            against: `in the last 7 days, vs ${totals.newUsersPrevious7d} the 7 days before`,
          }}
          detail={`${totals.newUsers30d} new in the last 30 days`}
          trend={{ values: totals.running, label: `Accounts at the end of each day over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="Picked this week"
          value={thisPercent === null ? "–" : `${thisPercent}%`}
          unit={`${thisWeek.picked} of ${thisWeek.eligible}`}
          change={
            thisPercent !== null && lastPercent !== null
              ? {
                  // Grey, not green or red: the week is still running, so
                  // it's naturally behind last week's final figure.
                  text: describeChange(thisPercent - lastPercent, " pts").text,
                  tone: "neutral",
                  against: `so far, vs last week’s final ${lastPercent}%`,
                }
              : undefined
          }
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
          value={churn.everPicked === 0 ? "–" : describeCount(churn.churned)}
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
          value={yesterday === null ? "–" : describeCount(yesterday)}
          unit="yesterday"
          change={
            yesterday !== null && weekBefore !== null
              ? { ...describeChange(yesterday - weekBefore), against: "vs the same day the week before" }
              : undefined
          }
          detail={`${describeCount(today)} so far today · ${averageActive.toFixed(1)} a day over ${RANGE_WORDS[range]}`}
          trend={{ values: activeUsers, label: `Daily active users over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="Playbacks · last 7 days"
          value={playsLastWeek === null ? "–" : describeCount(playsLastWeek)}
          unit="to yesterday"
          change={
            playsLastWeek !== null && playsWeekBefore !== null
              ? { ...describeChange(playsLastWeek - playsWeekBefore), against: `vs the 7 days before (${describeCount(playsWeekBefore)})` }
              : undefined
          }
          detail={`${describeCount(playbacks.thisMonth)} this month · ${describeCount(playbacks.lastMonth)} in all of last month`}
          trend={{ values: plays, label: `Playbacks per day over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="Spotify opens · last 7 days"
          value={opensLastWeek === null ? "–" : describeCount(opensLastWeek)}
          unit="to yesterday"
          change={
            opensLastWeek !== null && opensWeekBefore !== null
              ? { ...describeChange(opensLastWeek - opensWeekBefore), against: `vs the 7 days before (${describeCount(opensWeekBefore)})` }
              : undefined
          }
          detail={`${describeCount(spotifyOpens.thisMonth)} this month · ${describeCount(spotifyOpens.lastMonth)} in all of last month`}
          trend={{ values: opens, label: `Spotify opens per day over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="Friends via suggestions · last 7 days"
          value={acceptedLastWeek === null ? "–" : describeCount(acceptedLastWeek)}
          unit="to yesterday"
          change={
            acceptedLastWeek !== null && acceptedWeekBefore !== null
              ? { ...describeChange(acceptedLastWeek - acceptedWeekBefore), against: `vs the 7 days before (${describeCount(acceptedWeekBefore)})` }
              : undefined
          }
          detail={`${describeCount(requestsLastWeek)} requests sent in the same 7 days · ${describeCount(suggestionFriends.totalAccepted)} of ${describeCount(suggestionFriends.totalRequests)} accepted all time`}
          trend={{ values: accepted, label: `Friends added via suggestions per day over ${RANGE_WORDS[range]}` }}
        />

        <KpiCard
          label="GIF comments · last 7 days"
          value={describeCount(gifComments.lastWeek)}
          unit="to today"
          detail={`${describeCount(gifComments.total)} all time · Feed and Midweek Mix, replies included`}
          trend={{ values: gifs, label: `GIF comments per day over ${RANGE_WORDS[range]}` }}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel
          title="Daily active users"
          subtitle="People who opened Radia each day"
        >
          <DailyLineChart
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
          title="Submission rate per week"
          subtitle={`How many people picked, and the share of the accounts that existed at each Sunday reveal · ${weeksShown}`}
        >
          <WeeklyRateChart
            title="Submission rate per week"
            countLabel="People who picked"
            rateLabel="Submission rate"
            weeks={ratePoints(weeklyPicks.map((week) => ({ revealAt: week.revealAt, count: week.picked, outOf: week.eligible })))}
            emptyText="No reveals in this period yet"
          />
        </Panel>
        {retention ? (
          <>
            <Panel
              title="Last week’s pickers who picked again"
              subtitle={`Of the people who picked the week before, how many picked again · ${weeksShown}`}
            >
              <WeeklyRateChart
                title="Last week’s pickers who picked again"
                countLabel="Picked again"
                rateLabel="Share of last week’s pickers"
                weeks={ratePoints(retention.pickedAgain)}
                emptyText="Nobody has had the chance to pick twice yet"
              />
            </Panel>
            <Panel
              title="New accounts that picked in their first reveal"
              subtitle={`Of the accounts made in the week before each reveal, how many picked for it · ${weeksShown}`}
            >
              <WeeklyRateChart
                title="New accounts that picked in their first reveal"
                countLabel="New accounts that picked"
                rateLabel="Share of new accounts"
                weeks={ratePoints(retention.firstPicks)}
                emptyText="No new accounts in this period"
              />
            </Panel>
            <Panel
              title="Reveal open rate"
              subtitle={`Of the people who picked, how many opened the Feed within 24 hours of the reveal${
                retention.opensTrackedSince === null
                  ? ""
                  : ` · tracking began with the first reveal after ${describeRevealDay(retention.opensTrackedSince)}`
              }`}
            >
              <WeeklyRateChart
                title="Reveal open rate"
                countLabel="Pickers who opened it"
                rateLabel="Open rate"
                weeks={ratePoints(retention.revealOpens)}
                emptyText="No fully tracked reveals yet"
              />
            </Panel>
          </>
        ) : (
          <EmptyPanel>Couldn’t load the retention figures. Please try again.</EmptyPanel>
        )}
        <Panel
          title="Playbacks per day"
          subtitle={`Song previews played · ${describeCount(playsTotal)} over ${RANGE_WORDS[range]}`}
        >
          <DailyLineChart
            title="Playbacks per day"
            valueName="playbacks"
            emptyText="No playbacks recorded yet"
            days={playbacks.daily.map((day) => ({ day: day.day, value: day.plays }))}
          />
        </Panel>
        <Panel
          title="Spotify opens per day"
          subtitle={`“Open in Spotify” taps on posts · ${describeCount(opensTotal)} over ${RANGE_WORDS[range]}`}
        >
          <DailyLineChart
            title="Spotify opens per day"
            valueName="Spotify opens"
            emptyText="No Spotify opens recorded yet"
            days={spotifyOpens.daily.map((day) => ({ day: day.day, value: day.opens }))}
          />
        </Panel>
        <Panel
          title="Friends via suggestions per day"
          subtitle={`Friend requests from “People you might know” that were accepted · ${describeCount(acceptedTotal)} over ${RANGE_WORDS[range]}`}
        >
          <DailyLineChart
            title="Friends via suggestions per day"
            valueName="friends added"
            emptyText="No friends added via suggestions yet"
            days={suggestionFriends.daily.map((day) => ({
              day: day.day,
              value: day.accepted,
              details: [{ name: "requests sent", value: day.requests }],
            }))}
          />
        </Panel>
        <Panel
          title="GIF comments per day"
          subtitle={`GIF comments and replies, Feed and Midweek Mix · ${describeCount(gifsOverRange)} over ${RANGE_WORDS[range]}`}
        >
          <DailyLineChart
            title="GIF comments per day"
            valueName="GIF comments"
            emptyText="No GIF comments yet"
            days={gifComments.daily.map((day) => ({ day: day.day, value: day.gifComments }))}
          />
        </Panel>
      </div>

      {retention && (
        <Panel
          className="mt-4"
          title="Picks by join week"
          subtitle={`The share of each week’s new accounts that picked in each week since. Week 1 is their first reveal · always the latest ${CHART_WEEKS} join weeks at most, whatever the period above`}
        >
          <CohortTable cohorts={retention.cohorts} />
        </Panel>
      )}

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
