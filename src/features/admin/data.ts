import "server-only";
import { LATENCY_TARGETS_MS, REVEAL_SCHEDULE } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { overallRating, rateLatency, type LatencyRating } from "./latency";
import { countBetween, pickPercent, runningTotals, shiftDay } from "./overview";
import { PERFORMANCE_AREAS, type PerformanceArea, type PerformancePeriod } from "./performance";
import type { TimingKind } from "@/features/analytics/timings";
import type { AdminUserRow } from "./users-table";
import type { MixPromptFigures } from "./mix";
import type { NotificationStats } from "./notifications";
import { groupCohorts, trimLeadingEmpty, type CohortRow, type WeekShare } from "./retention";

// The admin centre's data. Every call goes through the logged-in person's
// own client (never the secret key), so the database's admin_* functions
// check for themselves that they're an admin.

const DAY_MS = 24 * 60 * 60 * 1000;

class AdminDataError extends Error {
  constructor(what: string, error: { code?: string; message: string }) {
    super(`Loading ${what} failed: ${error.code ?? ""} ${error.message}`);
  }
}

// --- Users ---------------------------------------------------------------------

// `count` as a percentage of `outOf` (not rounded), or null with nothing to
// measure.
function share(count: number, outOf: number): number | null {
  return outOf > 0 ? (count / outOf) * 100 : null;
}

export async function loadAdminUsers(): Promise<AdminUserRow[]> {
  const supabase = await createClient();
  const { previous } = await getRevealTimes();
  const { data, error } = await supabase.rpc("admin_users", { p_latest: new Date(previous).toISOString() });
  if (error) {
    console.error("Loading the admin users list failed:", error.code, error.message);
    throw new AdminDataError("the users list", error);
  }
  return (data ?? []).map((row) => ({
    id: row.user_id,
    name: row.display_name,
    signUpMethod: row.sign_up_method,
    createdAt: row.created_at,
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
    activityScore: Number(row.activity_score),
    visits7d: row.visits_7d,
    visits30d: row.visits_30d,
    friends: row.friends,
    groups: row.groups,
    picks: row.picks,
    likes: row.likes,
    comments: row.comments,
    playbacks: row.playbacks,
    spotifyOpens: row.spotify_opens,
    mixAnswers: row.mix_answers,
    mixListens: row.mix_listens,
    pickRate: share(row.eligible_picked, row.eligible_reveals),
    lastFour: row.recent_reveals > 0 ? { picked: row.recent_picked, reveals: row.recent_reveals } : null,
    streak: row.eligible_reveals > 0 ? row.streak : null,
    firstReveal: row.eligible_reveals > 0 ? (row.first_reveal_picked ? "picked" : "missed") : null,
    revealOpenRate: share(row.tracked_opened, row.tracked_picks),
    // Null for someone who has never picked, whatever the generated types say.
    revealsSincePick: row.reveals_since_pick as number | null,
  }));
}

// --- Midweek Mix -------------------------------------------------------------------

// Every opened prompt's figures, oldest first. The figures that need opens,
// listens or Spotify taps are null for a prompt that closed before their
// tracking began.
export async function loadMixPrompts(): Promise<MixPromptFigures[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_mix_prompts");
  if (error) {
    console.error("Loading the Midweek Mix figures failed:", error.code, error.message);
    throw new AdminDataError("the Midweek Mix figures", error);
  }
  return (data ?? []).map((row) => {
    const tracking: MixPromptFigures["tracking"] = row.tracking === "full" || row.tracking === "partial" ? row.tracking : "none";
    const tracked = (value: number | null) => (tracking === "none" || value === null ? null : value);
    // Averages are null when there's nothing to average, whatever the
    // generated types say.
    const average = (value: number | null) => (value === null || value === undefined ? null : Number(value));
    return {
      id: row.prompt_id,
      opensOn: row.opens_on,
      prompt: row.prompt,
      opensAt: row.opens_at,
      closesAt: row.closes_at,
      tracking,
      eligible: row.eligible,
      answers: row.answers,
      opened: tracked(row.opened),
      viewersWhoOpened: tracked(row.viewers_who_opened),
      views: row.views,
      listens: tracked(row.listens),
      comments: row.comments,
      commenters: row.commenters,
      spotifyOpens: tracked(row.spotify_opens),
      answersByDay: [row.answers_day_1, row.answers_day_2, row.answers_day_3, row.answers_day_4],
      answersFinal6h: row.answers_final_6h,
      avgViewsPerAnswer: average(row.avg_views_per_answer as number | null),
      avgReachPercent: average(row.avg_reach_percent as number | null),
    };
  });
}

// One prompt's first opens and answers per hour, from it opening to closing.
export async function loadMixTimeline(promptId: string): Promise<{ hour: string; opens: number; answers: number }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_mix_timeline", { p_prompt_id: promptId });
  if (error) {
    console.error("Loading the Midweek Mix timeline failed:", error.code, error.message);
    throw new AdminDataError("the Midweek Mix timeline", error);
  }
  return (data ?? []).map((row) => ({ hour: row.hour, opens: row.opens, answers: row.answers }));
}

// --- Notifications -----------------------------------------------------------------

// How many people have notifications on, what the rest answered, their
// devices, and the kinds they've switched off. Totals only.
export async function loadNotificationStats(): Promise<NotificationStats> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_notification_stats");
  if (error) {
    console.error("Loading the notification figures failed:", error.code, error.message);
    throw new AdminDataError("the notification figures", error);
  }
  const row = data[0];
  return {
    people: row.people,
    confirmed: row.confirmed,
    later: row.later,
    declined: row.declined,
    noAnswer: row.no_answer,
    lost: row.lost,
    devices: { apple: row.devices_apple, google: row.devices_google, other: row.devices_other },
    switchedOff: {
      reminder: row.off_reminder,
      reveal: row.off_reveal,
      friend_request: row.off_friend_request,
      request_accepted: row.off_request_accepted,
      comment: row.off_comment,
      mix: row.off_mix,
    },
  };
}

// --- Overview ----------------------------------------------------------------------

export type ActivityRange = "30" | "90" | "all";

export function parseActivityRange(value: string | string[] | undefined): ActivityRange {
  return value === "90" || value === "all" ? value : "30";
}

export type DailyActivity = { day: string; activeUsers: number; visits: number };

export type DailyPlaybacks = { day: string; plays: number };

export type DailySpotifyOpens = { day: string; opens: number };

export type DailySuggestionFriends = { day: string; requests: number; accepted: number };

export type KeyActionLatency = {
  kind: keyof typeof LATENCY_TARGETS_MS;
  targetMs: number;
  samples: number;
  failures: number;
  p90: number | null;
  p95: number | null;
  p99: number | null;
  rating: LatencyRating;
};

export type Overview = {
  // New accounts: the last 7 days (today included), the 7 days before
  // that, and the last 30 days; `running` is how many accounts existed at
  // the end of each day in `activity`.
  totals: { totalUsers: number; newUsers7d: number; newUsersPrevious7d: number; newUsers30d: number; running: number[] };
  activity: DailyActivity[];
  thisWeek: { eligible: number; picked: number; revealAt: number };
  lastWeek: { eligible: number; picked: number; revealAt: number };
  // The final share who picked for each of the last PICK_HISTORY_WEEKS
  // reveals, oldest first (null when nobody was eligible).
  pickHistory: { revealAt: number; percent: number | null }[];
  // Every revealed week in the chart's period, oldest first: how many
  // picked out of the accounts that existed at its reveal. Weeks nobody was
  // eligible for are left out. The upcoming reveal isn't here (it hasn't
  // closed yet).
  weeklyPicks: { revealAt: number; eligible: number; picked: number }[];
  latency: { overall: LatencyRating; actions: KeyActionLatency[] };
  // Preview plays: per Brisbane day over the chart's period, this calendar
  // month so far and the whole of last month.
  playbacks: { daily: DailyPlaybacks[]; thisMonth: number; lastMonth: number };
  // "Open in Spotify" taps, over the same periods as playbacks.
  spotifyOpens: { daily: DailySpotifyOpens[]; thisMonth: number; lastMonth: number };
  // "Add friend" on a friend suggestion: requests sent and friendships
  // accepted per Brisbane day over the chart's period, and all-time totals.
  suggestionFriends: { daily: DailySuggestionFriends[]; totalRequests: number; totalAccepted: number };
  // GIF comments and replies (Feed and Midweek Mix together) per Brisbane
  // day over the chart's period, the last 7 days (today included), and all
  // time. Counts only.
  gifComments: { daily: { day: string; gifComments: number }[]; lastWeek: number; total: number };
  // Churn as of the latest revealed week (revealAt): people who have ever
  // picked, split into active, at risk (missed 2 reveals) and churned (missed
  // 3), those who came back, churned people still opening Radia, and the
  // churned count a week earlier. Counts only (admin_churn).
  churn: {
    revealAt: number;
    everPicked: number;
    active: number;
    atRisk: number;
    churned: number;
    cameBack: number;
    watchers: number;
    churnedWeekAgo: number;
  };
};

// Today's date in Brisbane, e.g. "2026-12-06".
function brisbaneDate(instant: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: REVEAL_SCHEDULE.timeZone }).format(instant);
}

function daysBefore(date: string, days: number): string {
  return shiftDay(date, -days);
}

const PICK_HISTORY_WEEKS = 8;
// The most revealed weeks the weekly charts show, and the most join weeks in
// the cohort table.
export const CHART_WEEKS = 26;
const WEEK_MS = 7 * DAY_MS; // exact: Brisbane has no daylight saving

export async function loadOverview(range: ActivityRange): Promise<Overview> {
  const supabase = await createClient();
  const { now, previous, next } = await getRevealTimes();
  const today = brisbaneDate(now);
  const from = range === "all" ? null : daysBefore(today, Number(range) - 1);
  const earlierReveals = Array.from({ length: PICK_HISTORY_WEEKS - 1 }, (_, index) => previous - (index + 1) * WEEK_MS);

  const [totals, activity, thisWeek, lastWeek, timings, playbacks, months, spotifyOpens, spotifyMonths, suggestionDaily, suggestionTotals, gifDaily, gifTotal, users, churnNow, churnWeekAgo, ...earlierWeeks] = await Promise.all([
    supabase.rpc("admin_user_totals"),
    // The "all" range is limited only by the Data API's 1 000-row answers
    // (about 2.7 years of days).
    supabase.rpc("admin_daily_activity", { p_from: from as string, p_to: today }),
    supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(next).toISOString() }),
    supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(previous).toISOString() }),
    supabase.rpc("admin_timing_summary", { p_since: new Date(now - 7 * DAY_MS).toISOString() }),
    // The same period as the activity chart.
    supabase.rpc("admin_daily_playbacks", { p_from: from as string, p_to: today }),
    // The month totals, whatever the chart's period.
    supabase.rpc("admin_playback_months", { p_today: today }),
    // "Open in Spotify" taps, over the same periods as playbacks.
    supabase.rpc("admin_daily_spotify_opens", { p_from: from as string, p_to: today }),
    supabase.rpc("admin_spotify_open_months", { p_today: today }),
    // Friends added via suggestions, over the same period, and all time.
    supabase.rpc("admin_daily_suggestion_friends", { p_from: from as string, p_to: today }),
    supabase.rpc("admin_suggestion_friend_totals"),
    // GIF comments, over the same period, and all time.
    supabase.rpc("admin_gif_comment_counts", { p_from: from as string, p_to: today }),
    supabase.rpc("admin_gif_comment_total"),
    // Everyone's join date, for new accounts by day.
    supabase.rpc("admin_users"),
    // Churn as of the latest revealed week, and the week before it.
    supabase.rpc("admin_churn", { p_reveal_at: new Date(previous).toISOString() }),
    supabase.rpc("admin_churn", { p_reveal_at: new Date(previous - WEEK_MS).toISOString() }),
    ...earlierReveals.map((revealAt) => supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(revealAt).toISOString() })),
  ]);
  for (const [what, result] of [
    ["the totals", totals],
    ["daily activity", activity],
    ["this week's picks", thisWeek],
    ["last week's picks", lastWeek],
    ["timings", timings],
    ["daily playbacks", playbacks],
    ["the month's playbacks", months],
    ["daily Spotify opens", spotifyOpens],
    ["the month's Spotify opens", spotifyMonths],
    ["daily friends via suggestions", suggestionDaily],
    ["friends via suggestions totals", suggestionTotals],
    ["daily GIF comments", gifDaily],
    ["the GIF comments total", gifTotal],
    ["the users list", users],
    ["churn", churnNow],
    ["last week's churn", churnWeekAgo],
    ...earlierWeeks.map((week) => ["earlier weeks' picks", week] as const),
  ] as const) {
    if (result.error) {
      console.error(`Loading ${what} for the admin overview failed:`, result.error.code, result.error.message);
      throw new AdminDataError(what, result.error);
    }
  }

  const total = totals.data?.[0];
  const churnRow = churnNow.data?.[0];
  const summaries = new Map((timings.data ?? []).map((row) => [row.kind, row]));
  const actions = (Object.keys(LATENCY_TARGETS_MS) as (keyof typeof LATENCY_TARGETS_MS)[]).map((kind) => {
    const row = summaries.get(kind);
    const summary = {
      samples: row?.samples ?? 0,
      p90: (row?.p90 as number | null | undefined) ?? null,
      p95: (row?.p95 as number | null | undefined) ?? null,
      p99: (row?.p99 as number | null | undefined) ?? null,
    };
    const targetMs = LATENCY_TARGETS_MS[kind];
    return { kind, targetMs, failures: row?.failures ?? 0, ...summary, rating: rateLatency(summary, targetMs) };
  });

  const days = (activity.data ?? []).map((row) => ({ day: row.day, activeUsers: row.active_users, visits: row.visits }));
  const joined = (users.data ?? []).map((row) => brisbaneDate(Date.parse(row.created_at)));
  const gifDays = (gifDaily.data ?? []).map((row) => ({ day: row.day, gifComments: row.gif_comments }));
  const dailyPlays = (playbacks.data ?? []).map((row) => ({ day: row.day, plays: row.plays }));
  const rate = (result: typeof thisWeek) => pickPercent(result.data?.[0]?.picked ?? 0, result.data?.[0]?.eligible ?? 0);

  // The revealed weeks for the submission-rate chart: back to the start of
  // the chart's period (with "All", to the first account), and never more
  // than CHART_WEEKS, as each older week is its own call. The latest
  // PICK_HISTORY_WEEKS are already loaded; only older ones are fetched.
  const firstAccount = Math.min(now, ...(users.data ?? []).map((row) => Date.parse(row.created_at)));
  const periodStart = Math.max(
    from === null ? firstAccount : Date.parse(`${from}T00:00:00+10:00`),
    previous - (CHART_WEEKS - 1) * WEEK_MS,
  );
  const loaded = [
    { revealAt: previous, result: lastWeek },
    ...earlierWeeks.map((result, index) => ({ revealAt: earlierReveals[index], result })),
  ];
  const olderReveals: number[] = [];
  for (let revealAt = previous - PICK_HISTORY_WEEKS * WEEK_MS; revealAt >= periodStart; revealAt -= WEEK_MS) {
    olderReveals.push(revealAt);
  }
  const olderWeeks = await Promise.all(
    olderReveals.map((revealAt) => supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(revealAt).toISOString() })),
  );
  for (const result of olderWeeks) {
    if (result.error) {
      console.error("Loading earlier weeks' picks for the admin overview failed:", result.error.code, result.error.message);
      throw new AdminDataError("earlier weeks' picks", result.error);
    }
  }
  const weeklyPicks = [...loaded, ...olderWeeks.map((result, index) => ({ revealAt: olderReveals[index], result }))]
    .filter((week) => week.revealAt >= periodStart)
    .map((week) => ({ revealAt: week.revealAt, eligible: week.result.data?.[0]?.eligible ?? 0, picked: week.result.data?.[0]?.picked ?? 0 }))
    .filter((week) => week.eligible > 0)
    .reverse();

  return {
    totals: {
      totalUsers: total?.total_users ?? 0,
      newUsers7d: countBetween(joined, daysBefore(today, 6), today),
      newUsersPrevious7d: countBetween(joined, daysBefore(today, 13), daysBefore(today, 7)),
      newUsers30d: countBetween(joined, daysBefore(today, 29), today),
      running: runningTotals(joined, days.map((day) => day.day)),
    },
    activity: days,
    thisWeek: { eligible: thisWeek.data?.[0]?.eligible ?? 0, picked: thisWeek.data?.[0]?.picked ?? 0, revealAt: next },
    lastWeek: { eligible: lastWeek.data?.[0]?.eligible ?? 0, picked: lastWeek.data?.[0]?.picked ?? 0, revealAt: previous },
    pickHistory: [
      ...earlierWeeks.map((week, index) => ({ revealAt: earlierReveals[index], percent: rate(week) })).reverse(),
      { revealAt: previous, percent: rate(lastWeek) },
    ],
    weeklyPicks,
    latency: { overall: overallRating(actions.map((action) => action.rating)), actions },
    playbacks: {
      daily: dailyPlays,
      thisMonth: months.data?.[0]?.this_month ?? 0,
      lastMonth: months.data?.[0]?.last_month ?? 0,
    },
    spotifyOpens: {
      daily: (spotifyOpens.data ?? []).map((row) => ({ day: row.day, opens: row.opens })),
      thisMonth: spotifyMonths.data?.[0]?.this_month ?? 0,
      lastMonth: spotifyMonths.data?.[0]?.last_month ?? 0,
    },
    suggestionFriends: {
      daily: (suggestionDaily.data ?? []).map((row) => ({ day: row.day, requests: row.requests, accepted: row.accepted })),
      totalRequests: suggestionTotals.data?.[0]?.requests ?? 0,
      totalAccepted: suggestionTotals.data?.[0]?.accepted ?? 0,
    },
    gifComments: {
      daily: gifDays,
      lastWeek: gifDays.filter((row) => row.day >= daysBefore(today, 6)).reduce((sum, row) => sum + row.gifComments, 0),
      total: gifTotal.data?.[0]?.gif_comments ?? 0,
    },
    churn: {
      revealAt: previous,
      everPicked: churnRow?.ever_picked ?? 0,
      active: churnRow?.active ?? 0,
      atRisk: churnRow?.at_risk ?? 0,
      churned: churnRow?.churned ?? 0,
      cameBack: churnRow?.came_back ?? 0,
      watchers: churnRow?.watchers ?? 0,
      churnedWeekAgo: churnWeekAgo.data?.[0]?.churned ?? 0,
    },
  };
}

// --- Retention ---------------------------------------------------------------------

// The revealed weeks in the chart's period, oldest first (never starting with
// weeks that had nobody to measure), and the latest join weeks.
export type Retention = {
  // Of the people who picked the week before, those who picked again.
  pickedAgain: WeekShare[];
  // Of the accounts whose first reveal it was, those who picked.
  firstPicks: WeekShare[];
  // Of the people who picked, those who opened the reveal within 24 hours.
  // Only reveals since tracking began that are at least 24 hours old.
  revealOpens: WeekShare[];
  opensTrackedSince: number | null;
  // The latest CHART_WEEKS join weeks, newest first, whatever the period.
  cohorts: CohortRow[];
};

// Loaded apart from loadOverview, so if these can't be loaded the rest of the
// Overview still shows.
export async function loadRetention(range: ActivityRange): Promise<Retention> {
  const supabase = await createClient();
  const { now, previous } = await getRevealTimes();
  let count = CHART_WEEKS;
  if (range !== "all") {
    const from = Date.parse(`${daysBefore(brisbaneDate(now), Number(range) - 1)}T00:00:00+10:00`);
    count = Math.min(CHART_WEEKS, Math.floor((previous - from) / WEEK_MS) + 1);
  }
  const latest = new Date(previous).toISOString();
  const [weeks, cohorts] = await Promise.all([
    supabase.rpc("admin_retention_weeks", { p_latest: latest, p_weeks: count }),
    supabase.rpc("admin_cohorts", { p_latest: latest, p_weeks: CHART_WEEKS }),
  ]);
  for (const [what, { error }] of [
    ["the retention figures", weeks],
    ["the join weeks", cohorts],
  ] as const) {
    if (error) {
      console.error(`Loading ${what} for the admin overview failed:`, error.code, error.message);
      throw new AdminDataError(what, error);
    }
  }

  const rows = (weeks.data ?? []).map((row) => ({
    ...row,
    revealAt: Date.parse(row.reveal_at),
    // Null when there's no final figure, whatever the generated types say.
    opened: row.opened as number | null,
  }));
  const trackedSince = (weeks.data?.[0]?.tracked_since as string | null | undefined) ?? null;
  return {
    pickedAgain: trimLeadingEmpty(rows.map((row) => ({ revealAt: row.revealAt, count: row.picked_again, outOf: row.previous_picked }))),
    firstPicks: trimLeadingEmpty(rows.map((row) => ({ revealAt: row.revealAt, count: row.new_picked, outOf: row.new_accounts }))),
    revealOpens: trimLeadingEmpty(
      rows.flatMap((row) => (row.opened === null ? [] : [{ revealAt: row.revealAt, count: row.opened, outOf: row.picked }])),
    ),
    opensTrackedSince: trackedSince === null ? null : Date.parse(trackedSince),
    cohorts: groupCohorts(
      (cohorts.data ?? []).map((row) => ({
        firstRevealAt: Date.parse(row.first_reveal_at),
        week: row.week,
        accounts: row.accounts,
        picked: row.picked,
      })),
    ),
  };
}

// --- Performance -------------------------------------------------------------------

export type TimingFigures = {
  samples: number;
  failures: number;
  p50: number | null;
  p90: number | null;
  p95: number | null;
  p99: number | null;
};

export type AreaFigures = {
  area: PerformanceArea;
  targetMs: number;
  rating: LatencyRating;
  key: TimingFigures;
  server: TimingFigures | null;
  extras: { kind: TimingKind; figures: TimingFigures }[];
  daily: { day: string; p50: number | null; p95: number | null; samples: number }[];
  breakdown: ({ detail: string | null } & TimingFigures)[] | null;
};

export type Performance = { period: PerformancePeriod; from: string; to: string; areas: AreaFigures[] };

const NO_TIMINGS: TimingFigures = { samples: 0, failures: 0, p50: null, p90: null, p95: null, p99: null };

// Percentiles may be null (no successful timings), whatever the generated
// types say.
function figuresOf(row: { samples: number; failures: number; p50: number; p90: number; p95: number; p99: number } | undefined): TimingFigures {
  if (!row) return NO_TIMINGS;
  const orNull = (value: number | null | undefined) => (typeof value === "number" ? value : null);
  return {
    samples: row.samples,
    failures: row.failures,
    p50: orNull(row.p50),
    p90: orNull(row.p90),
    p95: orNull(row.p95),
    p99: orNull(row.p99),
  };
}

function check<T>(what: string, result: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (result.error) {
    console.error(`Loading ${what} for the admin performance page failed:`, result.error.code, result.error.message);
    throw new AdminDataError(what, result.error);
  }
  return result.data as T;
}

// Everything the Performance page shows, for the last `period` Brisbane days
// (today included).
export async function loadPerformance(period: PerformancePeriod): Promise<Performance> {
  const supabase = await createClient();
  const to = brisbaneDate(Date.now());
  const from = daysBefore(to, period - 1);
  // Midnight at the start of `from`, in Brisbane. Brisbane is always UTC+10
  // (no daylight saving), as the database's own day windows assume too.
  const since = new Date(Date.parse(`${from}T00:00:00+10:00`)).toISOString();

  const breakdownKinds = PERFORMANCE_AREAS.flatMap((area) => (area.breakdownKind ? [area.breakdownKind] : []));
  const [summary, dailies, breakdowns] = await Promise.all([
    supabase.rpc("admin_timing_summary", { p_since: since }),
    Promise.all(
      PERFORMANCE_AREAS.map((area) => supabase.rpc("admin_timing_daily", { p_kind: area.kind, p_from: from, p_to: to })),
    ),
    Promise.all(breakdownKinds.map((kind) => supabase.rpc("admin_timing_breakdown", { p_kind: kind, p_since: since }))),
  ]);

  const byKind = new Map(check("the timing summary", summary).map((row) => [row.kind, row]));
  const dailyRows = dailies.map((result) => check("daily timings", result));
  const breakdownRows = new Map(breakdownKinds.map((kind, index) => [kind, check("the timing breakdown", breakdowns[index])]));

  const areas = PERFORMANCE_AREAS.map((area, index): AreaFigures => {
    const key = figuresOf(byKind.get(area.kind));
    const targetMs = LATENCY_TARGETS_MS[area.kind as keyof typeof LATENCY_TARGETS_MS];
    return {
      area,
      targetMs,
      rating: rateLatency(key, targetMs),
      key,
      server: area.serverKind ? figuresOf(byKind.get(area.serverKind)) : null,
      extras: (area.extraKinds ?? []).map((kind) => ({ kind, figures: figuresOf(byKind.get(kind)) })),
      daily: (dailyRows[index] ?? []).map((row) => {
        const figures = figuresOf(row);
        return { day: row.day, p50: figures.p50, p95: figures.p95, samples: figures.samples };
      }),
      breakdown: area.breakdownKind
        ? (breakdownRows.get(area.breakdownKind) ?? []).map((row) => ({
            detail: (row.detail as string | null) ?? null,
            ...figuresOf(row),
          }))
        : null,
    };
  });

  return { period, from, to, areas };
}
