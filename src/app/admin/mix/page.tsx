import { Suspense, type ReactNode } from "react";
import { requireAdmin } from "@/features/admin/access";
import { ColumnChart, MixTimelineChart } from "@/features/admin/charts";
import { loadMixPrompts, loadMixTimeline } from "@/features/admin/data";
import { describeCount, SERIES } from "@/features/admin/format";
import {
  cumulativeTimeline,
  describeMixDate,
  describeMixPrompt,
  mixRates,
  parseMixPromptFilter,
  type MixPromptFigures,
} from "@/features/admin/mix";
import { MixPromptFilter } from "@/features/admin/mix-filter";
import { describeChange } from "@/features/admin/overview";
import { EmptyPanel, KpiCard, LoadingBlock, PageHeader, Panel, TABLE, TD, TH, type Change } from "@/features/admin/ui";

// The admin centre's Midweek Mix page: how many open the mix, answer it, and
// engage with each other's answers, prompt by prompt (admins only, checked
// here and in the layout). The dropdown focuses the whole page on one prompt.
// Like every admin page, visiting it is never a visit and records nothing.
export default function AdminMixPage({ searchParams }: { searchParams: Promise<{ prompt?: string | string[] }> }) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <MixContent searchParams={searchParams} />
    </Suspense>
  );
}

const LOAD_FAILED = "Couldn’t load the Midweek Mix figures. Please try again.";
const DECIMAL = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

const dash = (value: number | null, show: (value: number) => string = describeCount) => (value === null ? "–" : show(value));
const percent = (value: number | null) => dash(value, (number) => `${number}%`);
const decimal = (value: number | null) => dash(value, (number) => DECIMAL.format(number));

// A change against the prompt before, where more is better.
function changeFrom(now: number | null, before: number | null, unit: string, previous: MixPromptFigures | undefined): Change | undefined {
  if (now === null || before === null || !previous) return undefined;
  return { ...describeChange(now - before, unit), against: `vs ${describeMixDate(previous.opensOn)}` };
}

// Whether a prompt is still taking answers. The page is drawn per request
// (it reads the address), so this is the time of the request.
function isStillOpen(prompt: MixPromptFigures): boolean {
  const now = Date.now();
  return Date.parse(prompt.opensAt) <= now && now < Date.parse(prompt.closesAt);
}

// Values for a trend, oldest first, leaving out prompts that don't have one.
const trendOf = (prompts: MixPromptFigures[], value: (prompt: MixPromptFigures) => number | null) =>
  prompts.map(value).filter((one): one is number => one !== null);

async function MixContent({ searchParams }: { searchParams: Promise<{ prompt?: string | string[] }> }) {
  await requireAdmin();
  const search = await searchParams;

  const header = (prompts: MixPromptFigures[], current: string) => (
    <PageHeader
      title="Midweek Mix"
      subtitle="Opens, answers and what people do with each other’s answers, prompt by prompt. Times are Brisbane time."
    >
      <MixPromptFilter
        options={[...prompts].reverse().map((prompt) => ({ id: prompt.id, label: describeMixPrompt(prompt) }))}
        current={current}
      />
    </PageHeader>
  );

  let prompts: MixPromptFigures[];
  try {
    prompts = await loadMixPrompts();
  } catch {
    return (
      <>
        {header([], "all")}
        <EmptyPanel>{LOAD_FAILED}</EmptyPanel>
      </>
    );
  }

  const filter = parseMixPromptFilter(search.prompt, prompts.map((prompt) => prompt.id));
  if (prompts.length === 0) {
    return (
      <>
        {header(prompts, "all")}
        <EmptyPanel>No Midweek Mix prompts yet.</EmptyPanel>
      </>
    );
  }

  const chosen = filter === "all" ? null : (prompts.find((prompt) => prompt.id === filter) ?? null);
  let timeline: ReturnType<typeof cumulativeTimeline> = [];
  if (chosen) {
    try {
      timeline = cumulativeTimeline(await loadMixTimeline(chosen.id));
    } catch {
      return (
        <>
          {header(prompts, filter)}
          <EmptyPanel>{LOAD_FAILED}</EmptyPanel>
        </>
      );
    }
  }

  return (
    <>
      {header(prompts, chosen ? chosen.id : "all")}
      <Cards prompts={prompts} chosen={chosen} />
      <Charts prompts={prompts} chosen={chosen} timeline={timeline} />
      <PromptTable prompts={chosen ? [chosen] : prompts} />
    </>
  );
}

// --- KPI cards ----------------------------------------------------------------------

function Cards({ prompts, chosen }: { prompts: MixPromptFigures[]; chosen: MixPromptFigures | null }) {
  const focus = chosen ?? prompts[prompts.length - 1];
  const index = prompts.indexOf(focus);
  const previous = index > 0 ? prompts[index - 1] : undefined;
  const rates = mixRates(focus);
  const before = previous ? mixRates(previous) : null;
  const soFar = isStillOpen(focus) ? " so far" : "";
  // The trends only with "All prompts": one prompt has nothing to trend.
  const trend = (label: string, value: (prompt: MixPromptFigures) => number | null) =>
    chosen ? undefined : { values: trendOf(prompts, value), label: `${label}, prompt by prompt` };
  const perAnswer = (count: number) => (focus.answers > 0 ? DECIMAL.format(count / focus.answers) : "–");
  const untracked = focus.tracking === "none" ? "Not recorded before tracking began" : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        label="Submission rate"
        value={percent(rates.submission)}
        unit={`${focus.answers} of ${focus.eligible}${soFar}`}
        change={changeFrom(rates.submission, before?.submission ?? null, " pts", previous)}
        detail={`For ${describeMixPrompt(focus)}`}
        trend={trend("Submission rate", (prompt) => mixRates(prompt).submission)}
      />
      <KpiCard
        label="Opened"
        value={dash(focus.opened)}
        unit={focus.opened === null ? undefined : focus.opened === 1 ? "person" : "people"}
        change={changeFrom(focus.opened, previous?.opened ?? null, "", previous)}
        detail={untracked ?? (rates.open === null ? undefined : `${rates.open}% of accounts opened it${soFar}`)}
        trend={trend("People who opened it", (prompt) => prompt.opened)}
      />
      <KpiCard
        label="Completion rate"
        value={percent(rates.completion)}
        change={changeFrom(rates.completion, before?.completion ?? null, " pts", previous)}
        detail={
          untracked ??
          (focus.opened === null ? undefined : `${describeCount(Math.max(0, focus.opened - focus.answers))} opened but didn’t answer`)
        }
        trend={trend("Completion rate", (prompt) => mixRates(prompt).completion)}
      />
      <KpiCard
        label="Answers viewed"
        value={describeCount(focus.views)}
        change={changeFrom(focus.views, previous?.views ?? null, "", previous)}
        detail={`${decimal(focus.avgViewsPerAnswer)} views per answer · not counting your own`}
        trend={trend("Views of answers", (prompt) => prompt.views)}
      />
      <KpiCard
        label="Previews listened to"
        value={dash(focus.listens)}
        change={changeFrom(focus.listens, previous?.listens ?? null, "", previous)}
        detail={untracked ?? "One per person per answer heard"}
        trend={trend("Previews listened to", (prompt) => prompt.listens)}
      />
      <KpiCard
        label="Comments"
        value={describeCount(focus.comments)}
        change={changeFrom(focus.comments, previous?.comments ?? null, "", previous)}
        detail={`${perAnswer(focus.comments)} per answer · ${describeCount(focus.commenters)} ${focus.commenters === 1 ? "person" : "people"} commented`}
        trend={trend("Comments", (prompt) => prompt.comments)}
      />
      <KpiCard
        label="Spotify opens"
        value={dash(focus.spotifyOpens)}
        change={changeFrom(focus.spotifyOpens, previous?.spotifyOpens ?? null, "", previous)}
        detail={untracked ?? "“Open in Spotify” taps in the mix"}
        trend={trend("Spotify opens from the mix", (prompt) => prompt.spotifyOpens)}
      />
    </div>
  );
}

// --- Charts ---------------------------------------------------------------------------

const DAY_SERIES = [
  { key: "day1", label: "Tuesday", color: SERIES.blue },
  { key: "day2", label: "Wednesday", color: SERIES.orange },
  { key: "day3", label: "Thursday", color: SERIES.aqua },
  { key: "day4", label: "Friday", color: SERIES.yellow },
];

function Charts({
  prompts,
  chosen,
  timeline,
}: {
  prompts: MixPromptFigures[];
  chosen: MixPromptFigures | null;
  timeline: ReturnType<typeof cumulativeTimeline>;
}) {
  const category = (prompt: MixPromptFigures) => ({
    key: prompt.id,
    label: describeMixDate(prompt.opensOn),
    ...(chosen ? (prompt.id === chosen.id ? { highlighted: true } : { dimmed: true }) : {}),
  });
  const tracked = prompts.filter((prompt) => prompt.tracking !== "none");
  const untrackedCount = prompts.length - tracked.length;

  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-2">
      <Panel
        title="Submission rate per prompt"
        subtitle={chosen ? `${describeMixPrompt(chosen)} highlighted, with the others for comparison` : "Answers out of the accounts that existed when each prompt closed"}
      >
        <ColumnChart
          title="Submission rate per prompt"
          categories={prompts.map(category)}
          series={[{ key: "rate", label: "Submission rate", color: SERIES.blue }]}
          values={Object.fromEntries(prompts.map((prompt) => [prompt.id, { rate: mixRates(prompt).submission }]))}
          unit="%"
          emptyText="No answers yet"
        />
      </Panel>

      {chosen ? (
        <Panel
          title="Opened vs answered, hour by hour"
          subtitle={
            chosen.tracking === "none"
              ? "Opens weren’t recorded yet for this prompt, so only answers show (an answer counts as an open)"
              : "People who had opened it and answered it so far. The gap is people who opened it but hadn’t answered."
          }
        >
          <MixTimelineChart title="Opened vs answered" points={timeline} emptyText="Nobody opened it" />
        </Panel>
      ) : (
        <Panel
          title="Open rate vs completion rate"
          subtitle={`Open rate: people who opened it out of the accounts. Completion: answers out of people who opened it.${
            untrackedCount > 0 ? ` ${untrackedCount === 1 ? "One prompt" : `${untrackedCount} prompts`} from before opens were recorded ${untrackedCount === 1 ? "is" : "are"} left out.` : ""
          }`}
        >
          <ColumnChart
            title="Open rate vs completion rate"
            categories={tracked.map(category)}
            series={[
              { key: "open", label: "Open rate", color: SERIES.blue },
              { key: "completion", label: "Completion rate", color: SERIES.orange },
            ]}
            values={Object.fromEntries(
              tracked.map((prompt) => {
                const rates = mixRates(prompt);
                return [prompt.id, { open: rates.open, completion: rates.completion }];
              }),
            )}
            unit="%"
            emptyText="No opens recorded yet"
          />
        </Panel>
      )}

      <Panel
        title="Answers by day"
        subtitle={
          chosen ? (
            <>
              {describeCount(chosen.answersFinal6h)} in the last 6 hours before close
            </>
          ) : (
            "When answers came in: Tuesday, Wednesday, Thursday or Friday (Brisbane days)"
          )
        }
        className="xl:col-span-2"
      >
        {chosen ? (
          <ColumnChart
            title="Answers by day"
            categories={DAY_SERIES.map((day) => ({ key: day.key, label: day.label }))}
            series={[{ key: "answers", label: "Answers", color: SERIES.blue }]}
            values={Object.fromEntries(DAY_SERIES.map((day, index) => [day.key, { answers: chosen.answersByDay[index] }]))}
            emptyText="No answers"
          />
        ) : (
          <ColumnChart
            title="Answers by day"
            categories={prompts.map(category)}
            series={DAY_SERIES}
            values={Object.fromEntries(
              prompts.map((prompt) => [prompt.id, { day1: prompt.answersByDay[0], day2: prompt.answersByDay[1], day3: prompt.answersByDay[2], day4: prompt.answersByDay[3] }]),
            )}
            stacked
            emptyText="No answers yet"
          />
        )}
      </Panel>
    </div>
  );
}

// --- The per-prompt table ---------------------------------------------------------------

const COLUMNS = [
  "Date",
  "Prompt",
  "Eligible",
  "Opened",
  "Answered",
  "Submission",
  "Open rate",
  "Completion",
  "Views",
  "Views per answer",
  "Average reach",
  "Previews",
  "Comments",
  "Commenters",
  "Openers who viewed",
  "Spotify opens",
];

function PromptTable({ prompts }: { prompts: MixPromptFigures[] }) {
  return (
    <Panel
      className="mt-4"
      title="Per prompt"
      subtitle="Reach: the average share of each answerer’s friends and group-mates who viewed their answer. “–”: not recorded, or nothing to divide by."
    >
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className={TH}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...prompts].reverse().map((prompt) => {
              const rates = mixRates(prompt);
              const reach = prompt.avgReachPercent === null ? null : Math.round(prompt.avgReachPercent);
              const cells: ReactNode[] = [
                describeCount(prompt.eligible),
                dash(prompt.opened),
                describeCount(prompt.answers),
                percent(rates.submission),
                percent(rates.open),
                percent(rates.completion),
                describeCount(prompt.views),
                decimal(prompt.avgViewsPerAnswer),
                percent(reach),
                dash(prompt.listens),
                describeCount(prompt.comments),
                describeCount(prompt.commenters),
                percent(rates.openersWhoViewed),
                dash(prompt.spotifyOpens),
              ];
              return (
                <tr key={prompt.id}>
                  <td className={`${TD} whitespace-nowrap`}>{describeMixDate(prompt.opensOn)}</td>
                  <th scope="row" className={`${TD} max-w-80 text-left font-medium`}>
                    {prompt.prompt}
                    {prompt.tracking !== "full" && (
                      <span className="ml-2 inline-block rounded bg-admin-raised px-1.5 py-0.5 text-xs font-normal whitespace-nowrap text-admin-text-2">
                        {prompt.tracking === "partial" ? "partly tracked" : "before tracking"}
                      </span>
                    )}
                  </th>
                  {cells.map((cell, index) => (
                    <td key={COLUMNS[index + 2]} className={TD}>
                      {cell}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
