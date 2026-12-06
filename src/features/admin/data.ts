import "server-only";
import { LATENCY_TARGETS_MS, REVEAL_SCHEDULE } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { overallRating, rateLatency, type LatencyRating } from "./latency";
import { PERFORMANCE_AREAS, type PerformanceArea, type PerformancePeriod } from "./performance";
import type { TimingKind } from "@/features/analytics/timings";
import type { AdminUserRow } from "./users-table";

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

export async function loadAdminUsers(): Promise<AdminUserRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_users");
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
    visits7d: row.visits_7d,
    visits30d: row.visits_30d,
    friends: row.friends,
    groups: row.groups,
    picks: row.picks,
    likes: row.likes,
    comments: row.comments,
    playbacks: row.playbacks,
  }));
}

// --- Overview ----------------------------------------------------------------------

export type ActivityRange = "30" | "90" | "all";

export function parseActivityRange(value: string | string[] | undefined): ActivityRange {
  return value === "90" || value === "all" ? value : "30";
}

export type DailyActivity = { day: string; activeUsers: number; visits: number };

export type DailyPlaybacks = { day: string; plays: number };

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
  totals: { totalUsers: number; newUsers7d: number; newUsers30d: number };
  activity: DailyActivity[];
  thisWeek: { eligible: number; picked: number; revealAt: number };
  lastWeek: { eligible: number; picked: number; revealAt: number };
  latency: { overall: LatencyRating; actions: KeyActionLatency[] };
  // Preview plays: per Brisbane day over the chart's period, this calendar
  // month so far and the whole of last month.
  playbacks: { daily: DailyPlaybacks[]; thisMonth: number; lastMonth: number };
};

// Today's date in Brisbane, e.g. "2026-12-06".
function brisbaneDate(instant: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: REVEAL_SCHEDULE.timeZone }).format(instant);
}

function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

export async function loadOverview(range: ActivityRange): Promise<Overview> {
  const supabase = await createClient();
  const { now, previous, next } = await getRevealTimes();
  const today = brisbaneDate(now);
  const from = range === "all" ? null : daysBefore(today, Number(range) - 1);

  const [totals, activity, thisWeek, lastWeek, timings, playbacks, months] = await Promise.all([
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
  ]);
  for (const [what, result] of [
    ["the totals", totals],
    ["daily activity", activity],
    ["this week's picks", thisWeek],
    ["last week's picks", lastWeek],
    ["timings", timings],
    ["daily playbacks", playbacks],
    ["the month's playbacks", months],
  ] as const) {
    if (result.error) {
      console.error(`Loading ${what} for the admin overview failed:`, result.error.code, result.error.message);
      throw new AdminDataError(what, result.error);
    }
  }

  const total = totals.data?.[0];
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

  return {
    totals: {
      totalUsers: total?.total_users ?? 0,
      newUsers7d: total?.new_users_7d ?? 0,
      newUsers30d: total?.new_users_30d ?? 0,
    },
    activity: (activity.data ?? []).map((row) => ({ day: row.day, activeUsers: row.active_users, visits: row.visits })),
    thisWeek: { eligible: thisWeek.data?.[0]?.eligible ?? 0, picked: thisWeek.data?.[0]?.picked ?? 0, revealAt: next },
    lastWeek: { eligible: lastWeek.data?.[0]?.eligible ?? 0, picked: lastWeek.data?.[0]?.picked ?? 0, revealAt: previous },
    latency: { overall: overallRating(actions.map((action) => action.rating)), actions },
    playbacks: {
      daily: (playbacks.data ?? []).map((row) => ({ day: row.day, plays: row.plays })),
      thisMonth: months.data?.[0]?.this_month ?? 0,
      lastMonth: months.data?.[0]?.last_month ?? 0,
    },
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
