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
import { sourceOf, type PlaySyncRow, type SongChoiceRow, type SpotifyLookupRow, type WeekSaveRow } from "./spotify";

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
      answersByDay: [row.answers_day_1, row.answers_day_2, row.answers_day_3],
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
  latency: { overall: LatencyRating; actions: KeyActionLatency[] };
  // Preview plays: per Brisbane day over the chart's period, this calendar
  // month so far and the whole of last month.
  playbacks: { daily: DailyPlaybacks[]; thisMonth: number; lastMonth: number };
  // "Open in Spotify" taps, over the same periods as playbacks.
  spotifyOpens: { daily: DailySpotifyOpens[]; thisMonth: number; lastMonth: number };
  // "Add friend" on a friend suggestion: requests sent and friendships
  // accepted per Brisbane day over the chart's period, and all-time totals.
  suggestionFriends: { daily: DailySuggestionFriends[]; totalRequests: number; totalAccepted: number };
  // How many accounts have connected Spotify (a total, never who). Optional
  // only for older callers that build an Overview by hand; loadOverview
  // always gives it.
  spotifyConnected?: number;
};

// Today's date in Brisbane, e.g. "2026-12-06".
function brisbaneDate(instant: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: REVEAL_SCHEDULE.timeZone }).format(instant);
}

function daysBefore(date: string, days: number): string {
  return shiftDay(date, -days);
}

const PICK_HISTORY_WEEKS = 8;
const WEEK_MS = 7 * DAY_MS; // exact: Brisbane has no daylight saving

export async function loadOverview(range: ActivityRange): Promise<Overview> {
  const supabase = await createClient();
  const { now, previous, next } = await getRevealTimes();
  const today = brisbaneDate(now);
  const from = range === "all" ? null : daysBefore(today, Number(range) - 1);
  const earlierReveals = Array.from({ length: PICK_HISTORY_WEEKS - 1 }, (_, index) => previous - (index + 1) * WEEK_MS);

  const [totals, activity, thisWeek, lastWeek, timings, playbacks, months, spotifyOpens, spotifyMonths, suggestionDaily, suggestionTotals, users, spotifyConnected, ...earlierWeeks] = await Promise.all([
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
    // Everyone's join date, for new accounts by day.
    supabase.rpc("admin_users"),
    // Accounts with Spotify connected, now. On a database without the
    // function yet, the card shows "–" rather than the whole page failing.
    supabase.rpc("admin_spotify_connections").then((result) =>
      isMissingFunction(result.error) ? { ...result, data: null, error: null } : result,
    ),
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
    ["the users list", users],
    ["Spotify connections", spotifyConnected],
    ...earlierWeeks.map((week) => ["earlier weeks' picks", week] as const),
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

  const days = (activity.data ?? []).map((row) => ({ day: row.day, activeUsers: row.active_users, visits: row.visits }));
  const joined = (users.data ?? []).map((row) => brisbaneDate(Date.parse(row.created_at)));
  const dailyPlays = (playbacks.data ?? []).map((row) => ({ day: row.day, plays: row.plays }));
  const rate = (result: typeof thisWeek) => pickPercent(result.data?.[0]?.picked ?? 0, result.data?.[0]?.eligible ?? 0);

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
    spotifyConnected: typeof spotifyConnected.data === "number" ? spotifyConnected.data : undefined,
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

// Song lookups by whose Spotify keys they used: the person's own connection
// ("user") or Radia's ("app").
export type SpotifyLookupFigures = {
  // Server song searches per source: successful ones' percentiles and
  // counts, and every failure whatever its reason.
  bySource: Record<"user" | "app", TimingFigures>;
  // Searches and save lookups per Brisbane day, source and outcome; and
  // loading the song search's suggestions and playlists.
  lookups: SpotifyLookupRow[];
  // How long the song search's suggestions and playlists took to load, and
  // saving a week to Spotify.
  listening: { suggestions: TimingFigures; playlists: TimingFigures; saveWeek: TimingFigures };
  // Picks and Midweek Mix answers by where their song was chosen from.
  choices: SongChoiceRow[];
  // The hourly job saving people's plays, per Brisbane day.
  syncs: PlaySyncRow[];
  // Weeks saved to Spotify as playlists, per week.
  weeks: WeekSaveRow[];
};

export type Performance = {
  period: PerformancePeriod;
  from: string;
  to: string;
  areas: AreaFigures[];
  spotify: SpotifyLookupFigures;
};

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

// The Data API's answer when a function doesn't exist (yet): PostgREST's
// PGRST202, or Postgres's own 42883.
function isMissingFunction(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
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
  const [summary, dailies, breakdowns, searchSources, lookups, choices, syncs, weeks] = await Promise.all([
    supabase.rpc("admin_timing_summary", { p_since: since }),
    Promise.all(
      PERFORMANCE_AREAS.map((area) => supabase.rpc("admin_timing_daily", { p_kind: area.kind, p_from: from, p_to: to })),
    ),
    Promise.all(breakdownKinds.map((kind) => supabase.rpc("admin_timing_breakdown", { p_kind: kind, p_since: since }))),
    supabase.rpc("admin_timing_breakdown", { p_kind: "song-search-server", p_since: since }),
    // On a database without the Spotify lookup figures yet, the section shows
    // no data rather than the whole page failing.
    supabase.rpc("admin_spotify_lookups", { p_since: since }).then((result) =>
      isMissingFunction(result.error) ? { ...result, data: [], error: null } : result,
    ),
    supabase.rpc("admin_song_choices", { p_since: since }).then((result) =>
      isMissingFunction(result.error) ? { ...result, data: [], error: null } : result,
    ),
    supabase.rpc("admin_spotify_play_syncs", { p_since: since }).then((result) =>
      isMissingFunction(result.error) ? { ...result, data: [], error: null } : result,
    ),
    supabase.rpc("admin_spotify_week_saves", { p_since: since }).then((result) =>
      isMissingFunction(result.error) ? { ...result, data: [], error: null } : result,
    ),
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

  const spotify: SpotifyLookupFigures = {
    bySource: figuresBySource(
      (check("the song searches by source", searchSources) ?? []).map((row) => ({ detail: (row.detail as string | null) ?? null, ...figuresOf(row) })),
    ),
    lookups: (check("the Spotify lookups", lookups) ?? []).map((row) => ({
      day: row.day,
      action: row.action as SpotifyLookupRow["action"],
      source: row.source as SpotifyLookupRow["source"],
      outcome: row.outcome as SpotifyLookupRow["outcome"],
      lookups: row.lookups,
    })),
    listening: {
      suggestions: figuresOf(byKind.get("spotify-suggestions-server")),
      playlists: figuresOf(byKind.get("spotify-playlists-server")),
      saveWeek: figuresOf(byKind.get("spotify-save-week-server")),
    },
    choices: (check("where songs were chosen", choices) ?? []).map((row) => ({
      day: row.day,
      kind: row.kind as SongChoiceRow["kind"],
      source: row.source as SongChoiceRow["source"],
      choices: row.choices,
    })),
    syncs: (check("the play-saving runs", syncs) ?? []).map((row) => ({
      day: row.day,
      runs: row.runs,
      people: row.people,
      playsSaved: row.plays_saved,
      expired: row.expired,
      quota: row.quota,
      rateLimited: row.rate_limited,
      errors: row.errors,
    })),
    weeks: (check("the saved weeks", weeks) ?? []).map((row) => ({
      revealAt: row.reveal_at,
      feedCreated: row.feed_created,
      feedUpdated: row.feed_updated,
      groupCreated: row.group_created,
      groupUpdated: row.group_updated,
      savers: row.savers,
      // Null with no job runs that week, whatever the generated types say.
      connected: typeof row.connected === "number" ? row.connected : null,
    })),
  };

  return { period, from, to, areas, spotify };
}

// A timing breakdown by detail ("user", "user-quota", "app"…) added up by
// source. For the song-lookup kinds the database counts a timing with no
// detail (from before) as "app", and successful ones carry only "user" or
// "app", so each source's successful timings, old and new, are one row: its
// percentiles come from that row (the one with the most successes). Failures
// are counted whatever their reason.
function figuresBySource(rows: ({ detail: string | null } & TimingFigures)[]): Record<"user" | "app", TimingFigures> {
  const add = (source: "user" | "app"): TimingFigures => {
    const mine = rows.filter((row) => sourceOf(row.detail) === source);
    const busiest = mine.reduce<(typeof mine)[number] | undefined>(
      (best, row) => (row.samples > (best?.samples ?? 0) ? row : best),
      undefined,
    );
    return {
      samples: mine.reduce((sum, row) => sum + row.samples, 0),
      failures: mine.reduce((sum, row) => sum + row.failures, 0),
      p50: busiest?.p50 ?? null,
      p90: busiest?.p90 ?? null,
      p95: busiest?.p95 ?? null,
      p99: busiest?.p99 ?? null,
    };
  };
  return { user: add("user"), app: add("app") };
}
