import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { ColumnChart, MixTimelineChart } from "@/features/admin/charts";
import { loadMixPrompts, loadMixSchedule, loadMixTimeline } from "@/features/admin/data";
import { describeCount, describeDecimal, SERIES } from "@/features/admin/format";
import { loadOrNull } from "@/features/admin/load-or-null";
import {
  cumulativeTimeline,
  describeMixDate,
  describeMixPrompt,
  mixRates,
  parseMixPromptFilter,
  type MixPromptFigures,
} from "@/features/admin/mix";
import { MixPromptFilter } from "@/features/admin/mix-filter";
import { MixPromptTable } from "@/features/admin/mix-prompt-table";
import { mixScheduleWarnings } from "@/features/admin/mix-schedule";
import { MixScheduleTable } from "@/features/admin/mix-schedule-table";
import { describePercent, orNothing } from "@/features/admin/numbers";
import { changeAgainst } from "@/features/admin/overview";
import { CARD_GRID, EmptyPanel, KpiCard, LoadFailed, LoadingBlock, PageHeader, Panel, PANEL_GRID } from "@/features/admin/ui";

// The admin centre's Midweek Mix page: how many open the mix, answer it, and
// engage with each other's answers, prompt by prompt (admins only, checked
// here and in the layout). The dropdown focuses the figures on one prompt. The
// prompt schedule, where admins plan the weeks ahead, always shows every week,
// and it and the figures each show if the other can't be loaded.
// Like every admin page, visiting it is never a visit and records nothing.
export default function AdminMixPage({ searchParams }: { searchParams: Promise<{ prompt?: string | string[] }> }) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <MixContent searchParams={searchParams} />
    </Suspense>
  );
}

// The time of the request, as the page is drawn per request.
const requestTime = () => Date.now();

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
  const [prompts, weeks] = await Promise.all([loadOrNull(loadMixPrompts), loadOrNull(loadMixSchedule)]);
  const filter = parseMixPromptFilter(search.prompt, (prompts ?? []).map((prompt) => prompt.id));
  const chosen = prompts?.find((prompt) => prompt.id === filter) ?? null;
  const hours = chosen && (await loadOrNull(() => loadMixTimeline(chosen.id)));
  const figuresFailed = !prompts || (chosen && !hours);
  const now = requestTime();

  return (
    <>
      <PageHeader
        title="Midweek Mix"
        subtitle="Opens, answers and what people do with each other’s answers, prompt by prompt. Times are Brisbane time."
      >
        <MixPromptFilter
          options={[...(prompts ?? [])].reverse().map((prompt) => ({ id: prompt.id, label: describeMixPrompt(prompt) }))}
          current={filter}
        />
      </PageHeader>
      {weeks && <Warnings warnings={mixScheduleWarnings(weeks, now)} />}
      {figuresFailed ? (
        <LoadFailed what="the Midweek Mix figures" />
      ) : prompts.length === 0 ? (
        <EmptyPanel>No Midweek Mix prompts yet.</EmptyPanel>
      ) : (
        <>
          <Cards prompts={prompts} chosen={chosen} />
          <Charts prompts={prompts} chosen={chosen} timeline={cumulativeTimeline(hours ?? [])} />
        </>
      )}
      {weeks ? (
        <Panel
          className="mt-4"
          title="Prompt schedule"
          subtitle="This week and the next 8. Only confirmed prompts are released, never drafts. Times are Brisbane time."
        >
          <MixScheduleTable weeks={weeks} now={now} />
        </Panel>
      ) : (
        <div className="mt-4">
          <LoadFailed what="the prompt schedule" />
        </div>
      )}
      {!figuresFailed && prompts.length > 0 && <MixPromptTable prompts={chosen ? [chosen] : prompts} />}
    </>
  );
}

// Weeks that need an admin's attention, from the prompt schedule.
function Warnings({ warnings }: { warnings: string[] }) {
  return warnings.map((warning) => (
    <p key={warning} className="mb-4 rounded-lg border border-admin-warning/60 bg-admin-warning/10 px-4 py-3 text-sm font-medium">
      {warning}
    </p>
  ));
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
  const perAnswer = (count: number) => describeDecimal(focus.answers > 0 ? count / focus.answers : null);
  // A change against the prompt before, where more is better.
  const change = (now: number | null, then: number | null | undefined, unit?: string) =>
    previous && changeAgainst(now, then ?? null, `vs ${describeMixDate(previous.opensOn)}`, unit);
  const untracked = focus.tracking === "none" ? "Not recorded before tracking began" : undefined;

  return (
    <div className={CARD_GRID}>
      <KpiCard
        label="Submission rate"
        value={describePercent(rates.submission)}
        unit={`${focus.answers} of ${focus.eligible}${soFar}`}
        change={change(rates.submission, before?.submission, " pts")}
        detail={`For ${describeMixPrompt(focus)}`}
        trend={trend("Submission rate", (prompt) => mixRates(prompt).submission)}
      />
      <KpiCard
        label="Opened"
        value={orNothing(focus.opened, describeCount)}
        unit={focus.opened === null ? undefined : focus.opened === 1 ? "person" : "people"}
        change={change(focus.opened, previous?.opened)}
        detail={untracked ?? (rates.open === null ? undefined : `${rates.open}% of accounts opened it${soFar}`)}
        trend={trend("People who opened it", (prompt) => prompt.opened)}
      />
      <KpiCard
        label="Completion rate"
        value={describePercent(rates.completion)}
        change={change(rates.completion, before?.completion, " pts")}
        detail={
          untracked ??
          (focus.opened === null ? undefined : `${describeCount(Math.max(0, focus.opened - focus.answers))} opened but didn’t answer`)
        }
        trend={trend("Completion rate", (prompt) => mixRates(prompt).completion)}
      />
      <KpiCard
        label="Answers viewed"
        value={describeCount(focus.views)}
        change={change(focus.views, previous?.views)}
        detail={`${describeDecimal(focus.avgViewsPerAnswer)} views per answer · not counting your own`}
        trend={trend("Views of answers", (prompt) => prompt.views)}
      />
      <KpiCard
        label="Previews listened to"
        value={orNothing(focus.listens, describeCount)}
        change={change(focus.listens, previous?.listens)}
        detail={untracked ?? "One per person per answer heard"}
        trend={trend("Previews listened to", (prompt) => prompt.listens)}
      />
      <KpiCard
        label="Comments"
        value={describeCount(focus.comments)}
        change={change(focus.comments, previous?.comments)}
        detail={`${perAnswer(focus.comments)} per answer · ${describeCount(focus.commenters)} ${focus.commenters === 1 ? "person" : "people"} commented`}
        trend={trend("Comments", (prompt) => prompt.comments)}
      />
      <KpiCard
        label="Spotify opens"
        value={orNothing(focus.spotifyOpens, describeCount)}
        change={change(focus.spotifyOpens, previous?.spotifyOpens)}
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
  { key: "day4", label: "Friday", color: SERIES.purple },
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
    <div className={PANEL_GRID}>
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
