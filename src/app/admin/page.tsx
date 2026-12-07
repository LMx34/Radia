import { Suspense, type ReactNode } from "react";
import { CAPS_LABEL } from "@/components/buttons";
import { Card } from "@/components/card";
import { requireAdmin } from "@/features/admin/access";
import { ActivityChart, PlaybackChart } from "@/features/admin/activity-chart";
import { loadOverview, parseActivityRange, type ActivityRange, type Overview } from "@/features/admin/data";
import { RatingBadge, LATENCY_ACTION_NAMES } from "@/features/admin/rating";
import { monthChange, pickPercent } from "@/features/admin/overview";
import { PeriodLinks } from "@/features/admin/period-links";
import { describeMs } from "@/features/admin/trend-chart";
import { describeRevealTime } from "@/features/reveal/times";

// The admin centre's Overview: users, daily activity, who has picked this
// week, preview playbacks, and how fast Radia feels (admins only, checked here and in the layout).
export default function AdminOverviewPage({ searchParams }: PageProps<"/admin">) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Overview</h1>
      <Suspense fallback={<div className="h-96 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
        <OverviewContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function OverviewContent({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  await requireAdmin();
  const range = parseActivityRange((await searchParams).range);
  let overview: Overview;
  try {
    overview = await loadOverview(range);
  } catch {
    return <Card><p className="text-text-muted">Couldn’t load the overview. Please try again.</p></Card>;
  }
  const { totals, activity, thisWeek, lastWeek, latency, playbacks } = overview;

  const latest = activity.at(-1)?.activeUsers ?? 0;
  const average = activity.length ? activity.reduce((sum, day) => sum + day.activeUsers, 0) / activity.length : 0;
  const thisPercent = pickPercent(thisWeek.picked, thisWeek.eligible);
  const lastPercent = pickPercent(lastWeek.picked, lastWeek.eligible);
  const playsToday = playbacks.daily.at(-1)?.plays ?? 0;
  const playsAverage = playbacks.daily.length
    ? playbacks.daily.reduce((sum, day) => sum + day.plays, 0) / playbacks.daily.length
    : 0;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Tile label="Total users">
        <p className="text-4xl font-semibold tabular-nums">{totals.totalUsers}</p>
        <p className="mt-1 text-sm text-text-muted">
          {totals.newUsers7d} joined in the last 7 days · {totals.newUsers30d} in the last 30
        </p>
      </Tile>

      <Tile label="Picked this week">
        <p className="text-4xl font-semibold tabular-nums">
          {thisPercent === null ? "–" : `${thisPercent}%`}
          <span className="ml-2 text-base font-normal text-text-muted">
            {thisWeek.picked} of {thisWeek.eligible}
          </span>
        </p>
        <p className="mt-1 text-sm text-text-muted">
          So far, for {describeRevealTime(thisWeek.revealAt)}.{" "}
          {lastPercent !== null && (
            <>
              Last week’s final: {lastPercent}% ({lastWeek.picked} of {lastWeek.eligible})
              {thisPercent !== null && <> · <Difference points={thisPercent - lastPercent} /></>}
            </>
          )}
        </p>
      </Tile>

      <Tile label="Playbacks this month">
        <p className="text-4xl font-semibold tabular-nums">{playbacks.thisMonth}</p>
        <p className="mt-1 text-sm text-text-muted">
          Previews played since the 1st. Last month: {playbacks.lastMonth} ·{" "}
          {monthChange(playbacks.thisMonth, playbacks.lastMonth)}
        </p>
      </Tile>

      <div className="md:col-span-2">
        <Tile
          label="Daily active users"
          action={<PeriodLinks path="/admin" param="range" choices={RANGES} current={range} />}
        >
          <p className="mb-3 text-sm text-text-muted">
            <span className="text-2xl font-semibold text-text tabular-nums">{latest}</span> today ·{" "}
            {average.toFixed(1)} a day on average over this period
          </p>
          <ActivityChart days={activity} />
        </Tile>
      </div>

      <div className="md:col-span-2">
        <Tile
          label="Playbacks"
          action={<PeriodLinks path="/admin" param="range" choices={RANGES} current={range} />}
        >
          <p className="mb-3 text-sm text-text-muted">
            <span className="text-2xl font-semibold text-text tabular-nums">{playsToday}</span> today ·{" "}
            {playsAverage.toFixed(1)} a day on average over this period
          </p>
          <PlaybackChart days={playbacks.daily} />
        </Tile>
      </div>

      <div className="md:col-span-2">
        <Tile label="Latency · last 7 days" action={<RatingBadge rating={latency.overall} />}>
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm tabular-nums">
              <thead className="text-text-muted">
                <tr>
                  <th scope="col" className="px-1 py-2 font-medium">Action</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">p90</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">p95</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">p99</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">Target</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">Samples</th>
                  <th scope="col" className="px-1 py-2 font-medium">Rating</th>
                </tr>
              </thead>
              <tbody>
                {latency.actions.map((action) => (
                  <tr key={action.kind} className="border-t border-divider">
                    <th scope="row" className="px-1 py-2 font-medium">{LATENCY_ACTION_NAMES[action.kind]}</th>
                    <td className="px-1 py-2 text-right">{describeMs(action.p90)}</td>
                    <td className="px-1 py-2 text-right">{describeMs(action.p95)}</td>
                    <td className="px-1 py-2 text-right">{describeMs(action.p99)}</td>
                    <td className="px-1 py-2 text-right text-text-muted">{describeMs(action.targetMs)}</td>
                    <td className="px-1 py-2 text-right text-text-muted">
                      {action.samples}
                      {action.failures > 0 && <span className="block text-xs">{action.failures} failed</span>}
                    </td>
                    <td className="px-1 py-2"><RatingBadge rating={action.rating} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-text-muted">
            Excellent: 99% within the target. Good: 95%. Okay: 90%. Bad: fewer. The overall rating is the worst action’s.
          </p>
        </Tile>
      </div>
    </div>
  );
}

function Tile({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className={CAPS_LABEL}>{label}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Difference({ points }: { points: number }) {
  if (points === 0) return <>same as last week</>;
  return <>{points > 0 ? `▲ ${points}` : `▼ ${-points}`} pts</>;
}

const RANGES: { value: ActivityRange; label: string }[] = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All" },
];
