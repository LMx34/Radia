import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/access";
import { DailyLineChart, WeeklyRateChart } from "@/features/admin/charts";
import { DataTable } from "@/features/admin/data-table";
import { isDay } from "@/features/admin/dates";
import { describeCount, describeDay } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describeMixMoment } from "@/features/admin/mix-schedule";
import { orNothing, percentOf } from "@/features/admin/numbers";
import { EmptyPanel, LoadFailed, LoadingBlock, PageHeader, PANEL_GRID, Panel, RAISED_CARD } from "@/features/admin/ui";
import { BUTTON } from "@/features/agents/buttons";
import { HeadlineFigures } from "@/features/agents/reports/headline-figures";
import { KeepLooking } from "@/features/agents/reports/keep-looking";
import { ORIGIN_LABELS } from "@/features/agents/reports/labels";
import { loadRecommendations, loadReport, type Recommendation, type Report } from "@/features/agents/reports/load";
import { MarkRecommendation } from "@/features/agents/reports/mark";
import type { ReportAction, ReportFigures, ReportWeek, ReportWords } from "@/features/agents/reports/shape";
import { describeCost } from "@/features/agents/turns";

// One weekly report, by its reveal's date (admins only, checked here and in
// the layout).
type Params = Promise<{ date: string }>;

export default function AgentsReportPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <ReportContent params={params} />
    </Suspense>
  );
}

async function ReportContent({ params }: { params: Params }) {
  await requireAdmin();
  const { date } = await params;
  const known = isDay(date);
  // (Its own result is null when there's no such report.)
  const [loaded, recommendations] = known
    ? await Promise.all([loadOrNull(async () => ({ report: await loadReport(date) })), loadOrNull(() => loadRecommendations(date))])
    : [{ report: null }, null];
  const report = loaded?.report;
  return (
    <>
      <Link href="/admin/agents/reports" className="mb-3 flex min-h-10 w-fit items-center text-sm font-medium text-admin-accent focus-visible:outline-2 focus-visible:outline-admin-accent">
        ← All reports
      </Link>
      {!loaded ? (
        <LoadFailed what="this report" />
      ) : !report ? (
        <EmptyPanel>There’s no report for that date.</EmptyPanel>
      ) : report.status !== "published" || !report.words || !report.figures ? (
        <Unfinished report={report} />
      ) : (
        <Published report={report} words={report.words} figures={report.figures} recommendations={recommendations} />
      )}
    </>
  );
}

const fullDay = (day: string) => `${describeDay(day)} ${day.slice(0, 4)}`;

function Unfinished({ report: { revealDate, status, problem } }: { report: Report }) {
  return (
    <>
      <PageHeader title={`Week of the ${fullDay(revealDate)} reveal`} />
      <EmptyPanel>
        {status === "failed"
          ? `This report couldn’t be written. ${problem ?? ""}`
          : problem
            ? `This report is part-written. ${problem}`
            : "This report is being written. It takes a few minutes, and shows here when it’s done."}
      </EmptyPanel>
      {status === "writing" && <KeepLooking />}
    </>
  );
}

type PublishedProps = { report: Report; words: ReportWords; figures: ReportFigures; recommendations: Recommendation[] | null };

function Published({ report: { revealDate, origin, publishedAt, cents }, words, figures, recommendations }: PublishedProps) {
  const { charts, mixes } = figures;
  const about = [ORIGIN_LABELS[origin], publishedAt && describeMixMoment(publishedAt), describeCost(cents)].filter(Boolean).join(" · ");
  return (
    <>
      <PageHeader title={`Week of the ${fullDay(revealDate)} reveal`} subtitle={about}>
        <Link href={`/admin/agents?report=${revealDate}`} className={`${BUTTON} flex items-center`}>
          Ask about this report
        </Link>
      </PageHeader>

      <div className={`mb-4 ${RAISED_CARD} p-5`}>
        <p className="max-w-3xl text-xl leading-snug font-semibold">{words.headline}</p>
        <Points points={words.summary} />
      </div>

      <HeadlineFigures figures={figures.headline} />

      {/* One column that can be narrower than a wide table, so the table scrolls. */}
      <div className={`${PANEL_GRID} grid-cols-1`}>
        <Panel title="Suggested actions" subtitle="Mark what became of each. The next report follows them up.">
          <Actions actions={words.actions} recommendations={recommendations} />
        </Panel>

        <Panel title="What happened to past ones">
          {words.follow_ups.length === 0 ? (
            <p className="text-sm text-admin-text-2">There was nothing to follow up.</p>
          ) : (
            <ul className="space-y-4">
              {words.follow_ups.map(({ title, done, outcome }) => (
                <li key={title}>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-0.5 text-sm">
                    <span className={done ? "text-admin-up" : "text-admin-text-2"}>{done ? "Done. " : "Not done. "}</span>
                    {outcome}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Retention" subtitle="Of the people who picked the week before, those who picked again">
          <WeeklyRateChart title="Picked again, per reveal" countLabel="Picked again" rateLabel="% of last week’s pickers" weeks={weeksOf(charts.pickedAgain)} emptyText="Nobody could pick again yet." />
          <Points points={words.insights.retention} />
        </Panel>

        <Panel title="Engagement" subtitle="Picks for each reveal">
          <WeeklyRateChart title="Picks per reveal" countLabel="Picked" rateLabel="% of accounts" weeks={weeksOf(charts.picked)} emptyText="Nobody could pick yet." />
          <Points points={words.insights.engagement} />
        </Panel>

        <Panel title="People a day" subtitle="Who opened Radia, over the last 28 complete days">
          <DailyLineChart title="People a day" valueName="people" days={charts.dailyActive.map(({ day, people }) => ({ day, value: people }))} emptyText="Nobody had opened Radia yet." />
        </Panel>

        <Panel title="Midweek Mix" subtitle="The last ones to close">
          {mixes.length === 0 ? <p className="text-sm text-admin-text-2">No Midweek Mix had closed yet.</p> : <MixTable mixes={mixes} />}
        </Panel>

        <Panel title="Growth">
          {words.insights.growth.length === 0 ? <p className="text-sm text-admin-text-2">Nothing to add this week.</p> : <Points points={words.insights.growth} />}
        </Panel>

        {words.tables.map((table, index) => (
          <Panel key={index} title={table.title}>
            <Scrolling>
              <DataTable
                columns={table.columns.map((heading, column) => ({ heading, value: (row: string[]) => row[column], namesRow: column === 0 }))}
                rows={table.rows}
                rowKey={(row) => row.join("|")}
              />
            </Scrolling>
          </Panel>
        ))}
      </div>
    </>
  );
}

// A wide table scrolls by itself, never the page.
const Scrolling = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto">{children}</div>;

const weeksOf = (weeks: ReportWeek[]) =>
  weeks.map(({ revealDate, count, outOf }) => ({ key: revealDate, label: describeDay(revealDate), count, outOf, percent: percentOf(count, outOf) }));

function Points({ points }: { points: string[] }) {
  if (points.length === 0) return null;
  return (
    <ul className="mt-3 max-w-3xl list-disc space-y-1.5 pl-5 text-[15px] marker:text-admin-text-2">
      {points.map((point, index) => (
        <li key={index}>{point}</li>
      ))}
    </ul>
  );
}

const MixTable = ({ mixes }: { mixes: ReportFigures["mixes"] }) => (
  <Scrolling>
    <DataTable
      columns={[
        { heading: "Opened", value: (mix) => describeDay(mix.opensOn), namesRow: true },
        { heading: "Answers", value: (mix) => describeCount(mix.answers) },
        { heading: "Opened it", value: (mix) => orNothing(mix.opened, describeCount) },
        { heading: "Out of", value: (mix) => describeCount(mix.eligible) },
      ]}
      rows={mixes}
      rowKey={(mix) => mix.opensOn}
    />
  </Scrolling>
);

// The recommendations as they stand now or, if they can't be loaded, the
// actions as they were written.
function Actions({ actions, recommendations }: { actions: ReportAction[]; recommendations: Recommendation[] | null }) {
  if (actions.length === 0) return <p className="text-sm text-admin-text-2">There were none this week.</p>;
  return (
    <ol className="divide-y divide-admin-border">
      {recommendations && recommendations.length > 0
        ? recommendations.map((recommendation) => (
            <li key={recommendation.id} className="py-4 first:pt-0 last:pb-0">
              <Action action={recommendation.action} />
              <Status recommendation={recommendation} />
            </li>
          ))
        : actions.map((action, index) => (
            <li key={index} className="py-4 first:pt-0 last:pb-0">
              <Action action={action} />
            </li>
          ))}
    </ol>
  );
}

function Action({ action: { title, what, evidence, measure, check_on, area, effort, confidence } }: { action: ReportAction }) {
  return (
    <>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-0.5 text-xs text-admin-text-2">{`${area} · Effort: ${effort} · Confidence: ${confidence}`}</p>
      <p className="mt-2 text-[15px]">{what}</p>
      <dl className="mt-2 grid gap-1.5 text-sm">
        {[["Why", evidence], ["Measure", measure], ["Check on", fullDay(check_on)]].map(([term, text]) => (
          <div key={term}>
            <dt className="inline font-semibold text-admin-text-2">{`${term}: `}</dt>
            <dd className="inline">{text}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const STATUS = { open: "Open", done: "Done", dropped: "Dropped" } as const;

function Status({ recommendation: { id, status, note, decidedBy, decidedAt } }: { recommendation: Recommendation }) {
  return (
    <div className="mt-3 rounded-md bg-admin-raised p-3">
      <p className="text-sm">
        <span className={`font-semibold ${status === "done" ? "text-admin-up" : ""}`}>{STATUS[status]}</span>
        {decidedAt && <span className="text-admin-text-2">{` · ${decidedBy ?? "Someone"}, ${describeMixMoment(decidedAt)}`}</span>}
      </p>
      {note && <p className="mt-1 text-sm break-words whitespace-pre-wrap">{note}</p>}
      <div className="mt-2">
        <MarkRecommendation id={id} status={status} note={note} />
      </div>
    </div>
  );
}
