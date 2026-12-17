import { Fragment, Suspense, type ReactNode } from "react";
import type { TimingKind } from "@/features/analytics/timings";
import { requireAdmin } from "@/features/admin/access";
import { ColumnChart, HorizontalBarChart, LatencyTrendChart, type BarRow } from "@/features/admin/charts";
import {
  loadPerformance,
  type AreaFigures,
  type Performance,
  type SpotifyLookupFigures,
  type TimingFigures,
} from "@/features/admin/data";
import { describeCount, describeDay, describeMs, SERIES } from "@/features/admin/format";
import { PeriodLinks } from "@/features/admin/period-links";
import { failureRate, parsePerformancePeriod, type PerformancePeriod } from "@/features/admin/performance";
import { RatingBadge } from "@/features/admin/rating";
import { choiceShares, completionRate, dailyShare, failuresByReason, userShare } from "@/features/admin/spotify";
import { LatencyScoreCard } from "@/features/admin/score-card";
import { EmptyPanel, FiguresDisclosure, LoadingBlock, PageHeader, Panel, TABLE, TD, TH } from "@/features/admin/ui";

// The admin centre's Performance page: how long song searches, previews,
// friend searches and page loads take (admins only, checked here and in the
// layout). A scorecard of the four areas, then a section for each with its
// daily trend, its percentiles against the target, where the time goes and
// its breakdown, and the exact figures folded away underneath. Under Song
// search, lookups by whose Spotify keys they used (people's own or Radia's).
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
  let performance: Performance | null = null;
  try {
    performance = await loadPerformance(period);
  } catch {
    // Shown below, under the page's heading.
  }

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
        <EmptyPanel>Couldn’t load the performance figures. Please try again.</EmptyPanel>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
              <Fragment key={figures.area.id}>
                <AreaSection figures={figures} />
                {/* Song search's searches by whose Spotify keys they used, straight under it. */}
                {figures.area.id === "song-search" && <SpotifySection figures={performance.spotify} period={period} />}
              </Fragment>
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

const P50_P95 = [
  { key: "p50", label: "p50 (typical)", color: SERIES.blue },
  { key: "p95", label: "p95 (slow but common)", color: SERIES.orange },
];

// The tooltip's extra lines for a row: how many timings, and how many failed.
function notesFor(figures: TimingFigures): BarRow["notes"] {
  const rate = failureRate(figures.samples, figures.failures);
  return [
    { name: figures.samples === 1 ? "timing" : "timings", value: describeCount(figures.samples) },
    ...(rate !== null ? [{ name: "failed", value: `${rate}%` }] : []),
  ];
}

function AreaSection({ figures }: { figures: AreaFigures }) {
  const { area, targetMs, rating, key, server, extras, daily, breakdown } = figures;
  const anything = [key, server, ...extras.map((extra) => extra.figures)].some(
    (row) => row && row.samples + row.failures > 0,
  );

  const keyLabel = area.kind === "page-lcp" ? "Largest paint" : "What people wait for";
  const stages: { label: string; figures: TimingFigures; target?: number }[] = [
    { label: keyLabel, figures: key, target: targetMs },
    ...(server
      ? [{ label: area.serverKind === "deezer-preview-server" ? "Server (Deezer only)" : "Server’s part", figures: server }]
      : []),
    ...extras.map((extra) => ({ label: KIND_LABELS[extra.kind] ?? extra.kind, figures: extra.figures })),
  ];
  const breakdownTitle = area.kind === "preview-start" ? "By provider" : "By page";
  const breakdownLabel = (detail: string | null) =>
    area.kind === "preview-start"
      ? detail === null ? "No provider recorded" : (PROVIDERS[detail] ?? detail)
      : (detail ?? "Not recorded");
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

          {(stages.length > 1 || (breakdown && breakdown.length > 0)) && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              {stages.length > 1 && (
                <ChartBlock title="Where the time goes">
                  <HorizontalBarChart
                    title={`${area.title}: where the time goes`}
                    series={P50_P95}
                    rows={stages.map((stage) => ({
                      name: stage.label,
                      values: { p50: stage.figures.p50, p95: stage.figures.p95 },
                      notes: notesFor(stage.figures),
                    }))}
                    labelWidth={150}
                  />
                </ChartBlock>
              )}
              {breakdown && breakdown.length > 0 && (
                <ChartBlock title={breakdownTitle}>
                  <HorizontalBarChart
                    title={`${area.title}: ${breakdownTitle.toLowerCase()}`}
                    categoryName={area.kind === "preview-start" ? "Provider" : "Page"}
                    series={P50_P95}
                    rows={breakdown.map((row) => ({
                      name: breakdownLabel(row.detail),
                      values: { p50: row.p50, p95: row.p95 },
                      notes: notesFor(row),
                    }))}
                    labelWidth={150}
                  />
                </ChartBlock>
              )}
            </div>
          )}

          <FiguresDisclosure>
            <table className={`${TABLE} min-w-[44rem]`}>
              <thead>
                <tr>
                  {["Measure", "p50", "p90", "p95", "p99", "Target", "Successful", "Failure rate"].map((heading) => (
                    <th key={heading} scope="col" className={TH}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stages.map((stage) => (
                  <FiguresRow key={stage.label} label={stage.label} figures={stage.figures} targetMs={stage.target} />
                ))}
              </tbody>
            </table>
            {breakdown && breakdown.length > 0 && (
              <table className={`${TABLE} mt-4 min-w-[44rem]`}>
                <thead>
                  <tr>
                    {[area.kind === "preview-start" ? "Provider" : "Page", "p50", "p90", "p95", "p99", "Successful", "Failure rate"].map(
                      (heading) => (
                        <th key={heading} scope="col" className={TH}>{heading}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {breakdown.map((row) => (
                    <FiguresRow key={row.detail ?? "none"} label={breakdownLabel(row.detail)} figures={row} showTarget={false} />
                  ))}
                </tbody>
              </table>
            )}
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

function FiguresRow({
  label,
  figures,
  targetMs,
  showTarget = true,
}: {
  label: string;
  figures: TimingFigures;
  targetMs?: number;
  showTarget?: boolean;
}) {
  const rate = failureRate(figures.samples, figures.failures);
  return (
    <tr className="hover:bg-admin-raised">
      <th scope="row" className={`${TD} font-semibold`}>{label}</th>
      <td className={TD}>{describeMs(figures.p50)}</td>
      <td className={TD}>{describeMs(figures.p90)}</td>
      <td className={TD}>{describeMs(figures.p95)}</td>
      <td className={TD}>{describeMs(figures.p99)}</td>
      {showTarget && <td className={`${TD} text-admin-text-2`}>{targetMs === undefined ? "" : describeMs(targetMs)}</td>}
      <td className={`${TD} text-admin-text-2`}>{describeCount(figures.samples)}</td>
      <td className={`${TD} text-admin-text-2`}>{rate === null ? "–" : `${rate}%`}</td>
    </tr>
  );
}

const SOURCES = [
  { key: "user", label: "Their Spotify", color: SERIES.blue },
  { key: "app", label: "Radia’s keys", color: SERIES.orange },
] as const;

const ACTIONS: Record<string, string> = {
  search: "Search",
  save: "Save",
  suggestions: "Suggestions",
  playlists: "Playlists",
  "save-week": "Saving to Spotify",
};

const CHOICE_SOURCES: Record<string, string> = {
  search: "Search",
  suggestion: "Suggestion",
  playlist: "Playlist",
};

const REASONS: Record<string, string> = {
  expired: "Expired or revoked",
  quota: "Quota used up",
  "rate-limited": "Rate limited",
  error: "Other error",
};

// Song searches and save lookups by whose Spotify keys they used: people's
// own connection, or Radia's. Searches through people's own Spotify count
// against the Spotify OAuth app's quota rather than the live search app's.
function SpotifySection({ figures, period }: { figures: SpotifyLookupFigures; period: PerformancePeriod }) {
  const { bySource, lookups, listening, choices, syncs, weeks } = figures;
  const anyListening = [listening.suggestions, listening.playlists, listening.saveWeek].some(
    (row) => row.samples + row.failures > 0,
  );
  const share = userShare(lookups, "search");
  const days = dailyShare(lookups, "search");
  const failures = failuresByReason(lookups);
  const anyBySource = SOURCES.some(({ key }) => bySource[key].samples + bySource[key].failures > 0);

  return (
    <Panel
      id="spotify-lookups"
      title="Spotify lookups"
      subtitle={
        share === null
          ? `No song searches in the last ${period} days`
          : `${share}% of song searches used people’s own Spotify over the last ${period} days`
      }
    >
      <ChartBlock title="By source">
        {!anyBySource ? (
          <p className="text-sm text-admin-text-2">No data</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={`${TABLE} min-w-[36rem]`}>
              <thead>
                <tr>
                  {["Song search on the server", "p50", "p90", "p95", "p99", "Successful", "Failure rate"].map((heading) => (
                    <th key={heading} scope="col" className={TH}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SOURCES.map(({ key, label }) => (
                  <FiguresRow key={key} label={label} figures={bySource[key]} showTarget={false} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ChartBlock>

      <div className="mt-6">
        <ChartBlock title="Suggestions and playlists">
          {!anyListening ? (
            <p className="text-sm text-admin-text-2">No data</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={`${TABLE} min-w-[36rem]`}>
                <thead>
                  <tr>
                    {["Loading, from their Spotify", "p50", "p90", "p95", "p99", "Successful", "Failure rate"].map((heading) => (
                      <th key={heading} scope="col" className={TH}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <FiguresRow label="Suggestions" figures={listening.suggestions} showTarget={false} />
                  <FiguresRow label="Playlists" figures={listening.playlists} showTarget={false} />
                  <FiguresRow label="Saving to Spotify" figures={listening.saveWeek} showTarget={false} />
                </tbody>
              </table>
            </div>
          )}
        </ChartBlock>
      </div>

      <div className="mt-6">
        <ChartBlock title="Saved weeks">
          <SavedWeeks weeks={weeks} />
        </ChartBlock>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ChartBlock title="Searches per day by source">
          {days.length === 0 ? (
            <p className="text-sm text-admin-text-2">No data</p>
          ) : (
            <ColumnChart
              title="Song searches per day by source"
              categories={days.map((day) => ({ key: day.day, label: describeDay(day.day) }))}
              series={SOURCES.map(({ key, label, color }) => ({ key, label, color }))}
              values={Object.fromEntries(days.map((day) => [day.day, { user: day.user, app: day.app }]))}
              stacked
              emptyText="No data"
            />
          )}
        </ChartBlock>
        <ChartBlock title="Failures by reason">
          {lookups.length === 0 ? (
            <p className="text-sm text-admin-text-2">No data</p>
          ) : failures.length === 0 ? (
            <p className="text-sm text-admin-text-2">No failed lookups in this period.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <table className={TABLE}>
                <thead>
                  <tr>
                    {["Day", "Lookup", "Reason", "Failed"].map((heading) => (
                      <th key={heading} scope="col" className={TH}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {failures.map((row) => (
                    <tr key={`${row.day} ${row.action} ${row.reason}`} className="hover:bg-admin-raised">
                      <td className={TD}>{describeDay(row.day)}</td>
                      <td className={TD}>{ACTIONS[row.action] ?? row.action}</td>
                      <td className={TD}>{REASONS[row.reason] ?? row.reason}</td>
                      <td className={TD}>{describeCount(row.lookups)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ChartBlock>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ChartBlock title="Where songs were chosen">
          <SongChoices choices={choices} />
        </ChartBlock>
        <ChartBlock title="Saving plays">
          <PlaySyncs syncs={syncs} />
        </ChartBlock>
      </div>

      {days.length > 0 && (
        <FiguresDisclosure>
          <table className={`${TABLE} min-w-[32rem]`}>
            <thead>
              <tr>
                {["Day", "Their Spotify", "Radia’s keys", "Share through theirs"].map((heading) => (
                  <th key={heading} scope="col" className={TH}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const dayShare = userShare(
                  lookups.filter((row) => row.day === day.day),
                  "search",
                );
                return (
                  <tr key={day.day} className="hover:bg-admin-raised">
                    <th scope="row" className={`${TD} font-semibold`}>{describeDay(day.day)}</th>
                    <td className={TD}>{describeCount(day.user)}</td>
                    <td className={TD}>{describeCount(day.app)}</td>
                    <td className={`${TD} text-admin-text-2`}>{dayShare === null ? "–" : `${dayShare}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </FiguresDisclosure>
      )}
    </Panel>
  );
}

// Picks and Midweek Mix answers by where their song was chosen from: search,
// a suggestion or a playlist (the last two only for people connected to
// Spotify).
function SongChoices({ choices }: { choices: SpotifyLookupFigures["choices"] }) {
  const kinds = [
    { kind: "pick", label: "Picks", rows: choiceShares(choices, "pick") },
    { kind: "mix", label: "Midweek Mix answers", rows: choiceShares(choices, "mix") },
  ] as const;
  if (kinds.every(({ rows }) => rows.every((row) => row.choices === 0))) {
    return <p className="text-sm text-admin-text-2">No data</p>;
  }
  return (
    <table className={TABLE}>
      <thead>
        <tr>
          {["", ...Object.values(CHOICE_SOURCES)].map((heading) => (
            <th key={heading || "kind"} scope="col" className={TH}>{heading}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {kinds.map(({ kind, label, rows }) => (
          <tr key={kind} className="hover:bg-admin-raised">
            <th scope="row" className={`${TD} font-semibold`}>{label}</th>
            {rows.map((row) => (
              <td key={row.source} className={TD}>
                {describeCount(row.choices)}
                <span className="text-admin-text-2">{row.share === null ? "" : ` (${row.share}%)`}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Weeks saved to Spotify as playlists: per week (by its reveal's Brisbane
// date), playlists made and updated from the Feed and from groups, and the
// completion rate, the share of connected people who saved that week.
function SavedWeeks({ weeks }: { weeks: SpotifyLookupFigures["weeks"] }) {
  if (weeks.length === 0) return <p className="text-sm text-admin-text-2">No data</p>;
  // Brisbane is always UTC+10.
  const dayOf = (revealAt: string) => new Date(Date.parse(revealAt) + 10 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return (
    <div className="max-h-72 overflow-x-auto overflow-y-auto">
      <table className={`${TABLE} min-w-[36rem]`}>
        <thead>
          <tr>
            {["Week of", "Feed: made", "Feed: updated", "Groups: made", "Groups: updated", "People", "Completion rate"].map((heading) => (
              <th key={heading} scope="col" className={TH}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((row) => {
            const rate = completionRate(row);
            return (
              <tr key={row.revealAt} className="hover:bg-admin-raised">
                <th scope="row" className={`${TD} font-semibold`}>{describeDay(dayOf(row.revealAt))}</th>
                <td className={TD}>{describeCount(row.feedCreated)}</td>
                <td className={TD}>{describeCount(row.feedUpdated)}</td>
                <td className={TD}>{describeCount(row.groupCreated)}</td>
                <td className={TD}>{describeCount(row.groupUpdated)}</td>
                <td className={TD}>{describeCount(row.savers)}</td>
                <td className={`${TD} text-admin-text-2`}>{rate === null ? "–" : `${rate}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// The hourly job saving people's Spotify plays, per day: runs, the most
// people one run checked, the plays saved and failures by reason.
function PlaySyncs({ syncs }: { syncs: SpotifyLookupFigures["syncs"] }) {
  if (syncs.length === 0) return <p className="text-sm text-admin-text-2">No data</p>;
  return (
    <div className="max-h-72 overflow-x-auto overflow-y-auto">
      <table className={`${TABLE} min-w-[32rem]`}>
        <thead>
          <tr>
            {["Day", "Runs", "People", "Plays saved", "Expired", "Quota", "Rate limited", "Other"].map((heading) => (
              <th key={heading} scope="col" className={TH}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {syncs.map((row) => (
            <tr key={row.day} className="hover:bg-admin-raised">
              <th scope="row" className={`${TD} font-semibold`}>{describeDay(row.day)}</th>
              <td className={TD}>{describeCount(row.runs)}</td>
              <td className={TD}>{describeCount(row.people)}</td>
              <td className={TD}>{describeCount(row.playsSaved)}</td>
              <td className={TD}>{describeCount(row.expired)}</td>
              <td className={TD}>{describeCount(row.quota)}</td>
              <td className={TD}>{describeCount(row.rateLimited)}</td>
              <td className={TD}>{describeCount(row.errors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
