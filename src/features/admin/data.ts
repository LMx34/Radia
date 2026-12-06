import "server-only";
import { LATENCY_TARGETS_MS, REVEAL_SCHEDULE } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { overallRating, rateLatency, type LatencyRating } from "./latency";
import type { PerformancePeriod } from "./performance";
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
  }));
}

// --- Overview ----------------------------------------------------------------------

export type ActivityRange = "30" | "90" | "all";

export function parseActivityRange(value: string | string[] | undefined): ActivityRange {
  return value === "90" || value === "all" ? value : "30";
}

export type DailyActivity = { day: string; activeUsers: number; visits: number };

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

  const [totals, activity, thisWeek, lastWeek, timings] = await Promise.all([
    supabase.rpc("admin_user_totals"),
    // The "all" range is limited only by the Data API's 1 000-row answers
    // (about 2.7 years of days).
    supabase.rpc("admin_daily_activity", { p_from: from as string, p_to: today }),
    supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(next).toISOString() }),
    supabase.rpc("admin_pick_rate", { p_reveal_at: new Date(previous).toISOString() }),
    supabase.rpc("admin_timing_summary", { p_since: new Date(now - 7 * DAY_MS).toISOString() }),
  ]);
  for (const [what, result] of [
    ["the totals", totals],
    ["daily activity", activity],
    ["this week's picks", thisWeek],
    ["last week's picks", lastWeek],
    ["timings", timings],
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
  };
}

// --- Performance -------------------------------------------------------------------

// Stub for /feature admin-centre-performance: replaced by the implementation.
export async function loadPerformance(period: PerformancePeriod): Promise<unknown> {
  void period;
  return undefined;
}
