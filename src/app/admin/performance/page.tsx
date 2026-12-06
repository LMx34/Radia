import { Suspense, type ReactNode } from "react";
import { CAPS_LABEL } from "@/components/buttons";
import { Card } from "@/components/card";
import type { TimingKind } from "@/features/analytics/timings";
import { requireAdmin } from "@/features/admin/access";
import { loadPerformance, type AreaFigures, type Performance, type TimingFigures } from "@/features/admin/data";
import { PeriodLinks } from "@/features/admin/period-links";
import { failureRate, parsePerformancePeriod, type PerformancePeriod } from "@/features/admin/performance";
import { RatingBadge } from "@/features/admin/rating";
import { describeMs, TrendChart } from "@/features/admin/trend-chart";

// The admin centre's Performance page: how long song searches, previews,
// friend searches and page loads take (admins only, checked here and in the
// layout).
export default function AdminPerformancePage({ searchParams }: PageProps<"/admin/performance">) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Performance</h1>
      <Suspense fallback={<div className="h-96 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
        <PerformanceContent searchParams={searchParams} />
      </Suspense>
    </>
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
  let performance: Performance;
  try {
    performance = await loadPerformance(period);
  } catch {
    return (
      <Card>
        <p className="text-text-muted">Couldn’t load the performance figures. Please try again.</p>
      </Card>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          The last {period} days, {describeDate(performance.from)} to {describeDate(performance.to)} (Brisbane).
        </p>
        <PeriodLinks path="/admin/performance" param="period" choices={PERIODS} current={period} />
      </div>
      <div className="grid gap-4">
        {performance.areas.map((figures) => (
          <AreaSection key={figures.area.id} figures={figures} />
        ))}
      </div>
    </>
  );
}

const KIND_LABELS: Partial<Record<TimingKind, string>> = {
  "page-ttfb": "Time to first byte",
  "page-fcp": "First paint",
};

function AreaSection({ figures }: { figures: AreaFigures }) {
  const { area, targetMs, rating, key, server, extras, daily, breakdown } = figures;
  const anything = [key, server, ...extras.map((extra) => extra.figures)].some(
    (row) => row && row.samples + row.failures > 0,
  );

  return (
    <section aria-labelledby={`area-${area.id}`}>
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id={`area-${area.id}`} className={CAPS_LABEL}>{area.title}</h2>
          <RatingBadge rating={rating} />
        </div>
        {!anything ? (
          <p className="text-text-muted">No timings in this period.</p>
        ) : (
          <>
            <FiguresTable>
              <FiguresRow
                label={area.kind === "page-lcp" ? "Largest paint: what people wait for" : "What people wait for"}
                figures={key}
                targetMs={targetMs}
              />
              {server && (
                <FiguresRow
                  label={area.serverKind === "deezer-preview-server" ? "Server’s part (Deezer only)" : "Server’s part"}
                  figures={server}
                />
              )}
              {extras.map((extra) => (
                <FiguresRow key={extra.kind} label={KIND_LABELS[extra.kind] ?? extra.kind} figures={extra.figures} />
              ))}
            </FiguresTable>
            <div className="mt-4">
              <TrendChart days={daily} targetMs={targetMs} title={area.title} />
            </div>
            {breakdown && breakdown.length > 0 && (
              <Breakdown title={area.kind === "preview-start" ? "By provider" : "By page"} rows={breakdown} kind={area.kind} />
            )}
          </>
        )}
      </Card>
    </section>
  );
}

function FiguresTable({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[30rem] text-left text-sm tabular-nums">
        <thead className="text-text-muted">
          <tr>
            <th scope="col" className="px-1 py-1.5 font-medium"><span className="sr-only">Measure</span></th>
            {["p50", "p90", "p95", "p99", "Target", "Successful", "Failure rate"].map((heading) => (
              <th key={heading} scope="col" className="px-1 py-1.5 text-right font-medium">{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function FiguresRow({ label, figures, targetMs }: { label: string; figures: TimingFigures; targetMs?: number }) {
  const rate = failureRate(figures.samples, figures.failures);
  return (
    <tr className="border-t border-divider">
      <th scope="row" className="px-1 py-1.5 font-medium">{label}</th>
      <td className="px-1 py-1.5 text-right">{describeMs(figures.p50)}</td>
      <td className="px-1 py-1.5 text-right">{describeMs(figures.p90)}</td>
      <td className="px-1 py-1.5 text-right">{describeMs(figures.p95)}</td>
      <td className="px-1 py-1.5 text-right">{describeMs(figures.p99)}</td>
      <td className="px-1 py-1.5 text-right text-text-muted">{targetMs === undefined ? "" : describeMs(targetMs)}</td>
      <td className="px-1 py-1.5 text-right text-text-muted">{figures.samples}</td>
      <td className="px-1 py-1.5 text-right text-text-muted">{rate === null ? "–" : `${rate}%`}</td>
    </tr>
  );
}

const PROVIDERS: Record<string, string> = { itunes: "Apple", deezer: "Deezer" };

function Breakdown({ title, rows, kind }: { title: string; rows: ({ detail: string | null } & TimingFigures)[]; kind: TimingKind }) {
  const label = (detail: string | null) =>
    kind === "preview-start"
      ? detail === null ? "No provider recorded" : (PROVIDERS[detail] ?? detail)
      : (detail ?? "Not recorded");
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold text-text-2">{title}</h3>
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[22rem] text-left text-sm tabular-nums">
          <thead className="text-text-muted">
            <tr>
              <th scope="col" className="px-1 py-1.5 font-medium">{kind === "preview-start" ? "Provider" : "Page"}</th>
              {["Successful", "p50", "p95", "Failure rate"].map((heading) => (
                <th key={heading} scope="col" className="px-1 py-1.5 text-right font-medium">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rate = failureRate(row.samples, row.failures);
              return (
                <tr key={row.detail ?? "none"} className="border-t border-divider">
                  <th scope="row" className="px-1 py-1.5 font-medium">{label(row.detail)}</th>
                  <td className="px-1 py-1.5 text-right text-text-muted">{row.samples}</td>
                  <td className="px-1 py-1.5 text-right">{describeMs(row.p50)}</td>
                  <td className="px-1 py-1.5 text-right">{describeMs(row.p95)}</td>
                  <td className="px-1 py-1.5 text-right text-text-muted">{rate === null ? "–" : `${rate}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function describeDate(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    Date.parse(`${day}T00:00:00Z`),
  );
}
