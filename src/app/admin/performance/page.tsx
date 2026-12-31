import { Suspense, type ReactNode } from "react";
import type { TimingKind } from "@/features/analytics/timings";
import { requireAdmin } from "@/features/admin/access";
import { HorizontalBarChart, LatencyTrendChart, type BarRow } from "@/features/admin/charts";
import { loadPerformance, type AreaFigures, type TimingFigures } from "@/features/admin/data";
import { DataTable, type Column } from "@/features/admin/data-table";
import { describeCount, describeDay, describeMs, P50_P95, SERIES } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describePercent } from "@/features/admin/numbers";
import { PeriodLinks } from "@/features/admin/period-links";
import { failureRate, parsePerformancePeriod, type PerformancePeriod } from "@/features/admin/performance";
import { RatingBadge } from "@/features/admin/rating";
import { LatencyScoreCard } from "@/features/admin/score-card";
import { CARD_GRID, FiguresDisclosure, LoadFailed, LoadingBlock, PageHeader, Panel } from "@/features/admin/ui";

// The admin centre's Performance page: how long song searches, previews,
// friend searches and page loads take (admins only, checked here and in the
// layout). A scorecard of the four areas, then a section for each with its
// daily trend, its percentiles against the target, where the time goes and
// its breakdown, and the exact figures folded away underneath.
export default function AdminPerformancePage({ searchParams }: PageProps<"/admin/performance">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <PerformanceContent searchParams={searchParams} />
    </Suspense>
  );
}

const PERIODS: { value: PerformancePeriod; label: string }[] = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
];

async function PerformanceContent({ searchParams }: { searchParams: PageProps<"/admin/performance">["searchParams"] }) {
  await requireAdmin();
  const period = parsePerformancePeriod((await searchParams).period);
  const performance = await loadOrNull(() => loadPerformance(period));

  return (
    <>
      <PageHeader
        title="Performance"
        subtitle={
          performance
            ? `The last ${period} days, ${describeDay(performance.from)} to ${describeDay(performance.to)} (Brisbane). Times are what people wait for, measured on their devices.`
            : undefined
        }
      >
        <PeriodLinks path="/admin/performance" param="period" choices={PERIODS} current={period} />
      </PageHeader>

      {!performance ? (
        <LoadFailed what="the performance figures" />
      ) : (
        <>
          <div className={CARD_GRID}>
            {performance.areas.map(({ area, key, targetMs, rating }) => (
              <LatencyScoreCard
                key={area.id}
                title={area.title}
                href={`#${area.id}`}
                p95={key.p95}
                targetMs={targetMs}
                rating={rating}
                samples={key.samples}
                failures={key.failures}
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-admin-text-2">
            Excellent: 99% within the target. Good: 95%. Okay: 90%. Bad: fewer. The bar is the p95, the tick the target.
          </p>

          <div className="mt-6 grid gap-4">
            {performance.areas.map((figures) => (
              <AreaSection key={figures.area.id} figures={figures} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

const KIND_LABELS: Partial<Record<TimingKind, string>> = {
  "page-ttfb": "Time to first byte",
  "page-fcp": "First paint",
};

const PROVIDERS: Record<string, string> = { itunes: "Apple", deezer: "Deezer" };

// How an area's breakdown reads: by music provider, or by page.
const BY_PROVIDER = {
  title: "By provider",
  heading: "Provider",
  describe: (detail: string | null) => (detail === null ? "No provider recorded" : (PROVIDERS[detail] ?? detail)),
};
const BY_PAGE = { title: "By page", heading: "Page", describe: (detail: string | null) => detail ?? "Not recorded" };

// A named set of timings: a stage of the wait, or one part of a breakdown.
type Measure = { label: string; figures: TimingFigures; target?: number };

// The "Show figures" tables' columns. Only the stages have a target.
function figureColumns(heading: string, withTarget: boolean): Column<Measure>[] {
  return [
    { heading, value: ({ label }) => label, className: "font-semibold", namesRow: true },
    ...(["p50", "p90", "p95", "p99"] as const).map((key) => ({ heading: key, value: ({ figures }: Measure) => describeMs(figures[key]) })),
    ...(withTarget
      ? [{ heading: "Target", value: ({ target }: Measure) => (target === undefined ? "" : describeMs(target)), className: "text-admin-text-2" }]
      : []),
    { heading: "Successful", value: ({ figures }) => describeCount(figures.samples), className: "text-admin-text-2" },
    { heading: "Failure rate", value: ({ figures }) => describePercent(failureRate(figures.samples, figures.failures)), className: "text-admin-text-2" },
  ];
}

function FiguresTable({ heading, measures, withTarget = false, className = "" }: { heading: string; measures: Measure[]; withTarget?: boolean; className?: string }) {
  return (
    <DataTable
      columns={figureColumns(heading, withTarget)}
      rows={measures}
      rowKey={(measure) => measure.label}
      className={`min-w-[44rem] ${className}`}
      rowClassName="hover:bg-admin-raised"
    />
  );
}

// Measures as pairs of bars, p50 and p95. The tooltip also says how many
// timings each has, and how many failed.
function measureBars(measures: Measure[]): BarRow[] {
  return measures.map(({ label, figures }) => {
    const rate = failureRate(figures.samples, figures.failures);
    return {
      name: label,
      values: { p50: figures.p50, p95: figures.p95 },
      notes: [
        { name: figures.samples === 1 ? "timing" : "timings", value: describeCount(figures.samples) },
        ...(rate !== null ? [{ name: "failed", value: `${rate}%` }] : []),
      ],
    };
  });
}

function AreaSection({ figures }: { figures: AreaFigures }) {
  const { area, targetMs, rating, key, server, extras, daily, breakdown } = figures;
  const anything = [key, server, ...extras.map((extra) => extra.figures)].some(
    (row) => row && row.samples + row.failures > 0,
  );

  const keyLabel = area.kind === "page-lcp" ? "Largest paint" : "What people wait for";
  const stages: Measure[] = [
    { label: keyLabel, figures: key, target: targetMs },
    ...(server
      ? [{ label: area.serverKind === "deezer-preview-server" ? "Server (Deezer only)" : "Server’s part", figures: server }]
      : []),
    ...extras.map((extra) => ({ label: KIND_LABELS[extra.kind] ?? extra.kind, figures: extra.figures })),
  ];
  const by = area.kind === "preview-start" ? BY_PROVIDER : BY_PAGE;
  const parts: Measure[] = (breakdown ?? []).map((row) => ({ label: by.describe(row.detail), figures: row }));
  const rate = failureRate(key.samples, key.failures);

  return (
    <Panel
      id={area.id}
      title={area.title}
      subtitle={`Target ${describeMs(targetMs)} · ${describeCount(key.samples)} timings${rate !== null ? ` · ${rate}% failed` : ""}`}
      action={<RatingBadge rating={rating} />}
    >
      {!anything ? (
        <p className="text-sm text-admin-text-2">No timings in this period.</p>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-5">
            <ChartBlock title="Daily trend" className="lg:col-span-3">
              <LatencyTrendChart title={`${area.title}: daily p50 and p95`} days={daily} targetMs={targetMs} />
            </ChartBlock>
            <ChartBlock title="Percentiles against the target" className="lg:col-span-2">
              <HorizontalBarChart
                title={`${area.title}: percentiles`}
                labelWidth={56}
                series={[{ key: "time", label: "time", color: SERIES.blue }]}
                targetMs={targetMs}
                rows={(["p50", "p90", "p95", "p99"] as const).map((percentile) => ({
                  name: percentile,
                  values: { time: key[percentile] },
                }))}
              />
            </ChartBlock>
          </div>

          {(stages.length > 1 || parts.length > 0) && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              {stages.length > 1 && (
                <ChartBlock title="Where the time goes">
                  <HorizontalBarChart
                    title={`${area.title}: where the time goes`}
                    series={[...P50_P95]}
                    rows={measureBars(stages)}
                    labelWidth={150}
                  />
                </ChartBlock>
              )}
              {parts.length > 0 && (
                <ChartBlock title={by.title}>
                  <HorizontalBarChart
                    title={`${area.title}: ${by.title.toLowerCase()}`}
                    categoryName={by.heading}
                    series={[...P50_P95]}
                    rows={measureBars(parts)}
                    labelWidth={150}
                  />
                </ChartBlock>
              )}
            </div>
          )}

          <FiguresDisclosure>
            <FiguresTable heading="Measure" measures={stages} withTarget />
            {parts.length > 0 && <FiguresTable heading={by.heading} measures={parts} className="mt-4" />}
          </FiguresDisclosure>
        </>
      )}
    </Panel>
  );
}

function ChartBlock({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-admin-text-2 uppercase">{title}</h3>
      {children}
    </div>
  );
}
