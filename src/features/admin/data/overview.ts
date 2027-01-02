import "server-only";
import { LATENCY_TARGETS_MS } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import type { Db } from "@/lib/db";
import { brisbaneDay, DAY_MS, shiftDay, startOfDay, WEEK_MS } from "../dates";
import { overallRating, rateLatency, type LatencyRating } from "../latency";
import { percentOf, sum } from "../numbers";
import { countBetween, runningTotals } from "../overview";
import { clientFor, loadRow, loadRows, type LoadAs } from "./call";
import { timingFigures } from "./performance";
import { CHART_WEEKS, firstDayOf, type ActivityRange } from "./range";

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

// How many picked for a reveal, out of the accounts that existed at it.
type PickWeek = { revealAt: number; eligible: number; picked: number };

export type Overview = {
  // New accounts: the last 7 days (today included), the 7 days before
  // that, and the last 30 days; `running` is how many accounts existed at
  // the end of each day in `activity`.
  totals: { totalUsers: number; newUsers7d: number; newUsersPrevious7d: number; newUsers30d: number; running: number[] };
  activity: DailyActivity[];
  thisWeek: PickWeek;
  lastWeek: PickWeek;
  // The final share who picked for each of the last PICK_HISTORY_WEEKS
  // reveals, oldest first (null when nobody was eligible).
  pickHistory: { revealAt: number; percent: number | null }[];
  // Every revealed week in the chart's period, oldest first. Weeks nobody was
  // eligible for are left out. The upcoming reveal isn't here (it hasn't
  // closed yet).
  weeklyPicks: PickWeek[];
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

const PICK_HISTORY_WEEKS = 8;

// Everything the Overview shows except its retention figures. Each part below
// loads one of them, so a new metric is a new part.
export async function loadOverview(range: ActivityRange, as?: LoadAs): Promise<Overview> {
  const db = await clientFor(as);
  const { now, previous, next } = await getRevealTimes();
  const today = brisbaneDay(now);
  const from = firstDayOf(range, today);
  // The daily charts' period. "All" (a null start) is limited only by the
  // Data API's 1 000-row answers (about 2.7 years of days).
  const days: Days = { p_from: from as string, p_to: today };

  const [totalUsers, joinedAt, activity, thisWeek, recentWeeks, latency, playbacks, spotifyOpens, suggestionFriends, gifComments, churn] =
    await Promise.all([
      loadRow(db, "the user totals", "admin_user_totals", undefined as never),
      as?.asServer ? loadJoinDays(db) : loadJoinDates(db),
      loadActivity(db, days),
      loadPickWeek(db, "this week's picks", next),
      Promise.all(revealsBack(previous, PICK_HISTORY_WEEKS).map((revealAt) => loadPickWeek(db, "recent weeks' picks", revealAt))),
      loadLatency(db, now),
      loadPlaybacks(db, days),
      loadSpotifyOpens(db, days),
      loadSuggestionFriends(db, days),
      loadGifComments(db, days),
      loadChurn(db, previous),
    ]);

  // The submission-rate chart goes back to the start of its period (with
  // "All", to the first account), and never more than CHART_WEEKS, as each
  // week is its own call. Only the weeks not already loaded are fetched.
  const periodStart = from === null ? Math.min(now, ...joinedAt) : startOfDay(from);
  const inPeriod = (revealAt: number) => revealAt >= periodStart;
  const olderReveals = revealsBack(previous, CHART_WEEKS).slice(PICK_HISTORY_WEEKS).filter(inPeriod);
  const olderWeeks = await Promise.all(olderReveals.map((revealAt) => loadPickWeek(db, "earlier weeks' picks", revealAt)));

  const joined = joinedAt.map(brisbaneDay);
  // Accounts made between two days, each given as days before today.
  const joinedBetween = (first: number, last: number) => countBetween(joined, shiftDay(today, -first), shiftDay(today, -last));
  return {
    totals: {
      totalUsers: totalUsers?.total_users ?? 0,
      newUsers7d: joinedBetween(6, 0),
      newUsersPrevious7d: joinedBetween(13, 7),
      newUsers30d: joinedBetween(29, 0),
      running: runningTotals(joined, activity.map((day) => day.day)),
    },
    activity,
    thisWeek,
    lastWeek: recentWeeks[0],
    pickHistory: recentWeeks.map((week) => ({ revealAt: week.revealAt, percent: percentOf(week.picked, week.eligible) })).reverse(),
    weeklyPicks: [...recentWeeks, ...olderWeeks].filter((week) => inPeriod(week.revealAt) && week.eligible > 0).reverse(),
    latency,
    playbacks,
    spotifyOpens,
    suggestionFriends,
    gifComments,
    churn,
  };
}

// --- The parts -----------------------------------------------------------------

type Days = { p_from: string; p_to: string };

// The latest `count` reveals, newest first.
function revealsBack(latest: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => latest - index * WEEK_MS);
}

// When each account was made, for new accounts by day.
async function loadJoinDates(db: Db): Promise<number[]> {
  const rows = await loadRows(db, "the users list", "admin_users", undefined as never);
  return rows.map((row) => Date.parse(row.created_at));
}

// The same for the server, which may not read admin_users, as it holds names:
// the start of the day each account was made.
async function loadJoinDays(db: Db): Promise<number[]> {
  const rows = await loadRows(db, "the days people joined", "agent_join_days", undefined as never);
  return rows.flatMap((row) => Array<number>(row.accounts).fill(startOfDay(row.day)));
}

async function loadActivity(db: Db, days: Days): Promise<DailyActivity[]> {
  const rows = await loadRows(db, "daily activity", "admin_daily_activity", days);
  return rows.map((row) => ({ day: row.day, activeUsers: row.active_users, visits: row.visits }));
}

async function loadPickWeek(db: Db, what: string, revealAt: number): Promise<PickWeek> {
  const row = await loadRow(db, what, "admin_pick_rate", { p_reveal_at: new Date(revealAt).toISOString() });
  return { revealAt, eligible: row?.eligible ?? 0, picked: row?.picked ?? 0 };
}

// The key actions' timings over the last 7 days.
async function loadLatency(db: Db, now: number): Promise<Overview["latency"]> {
  const rows = await loadRows(db, "timings", "admin_timing_summary", { p_since: new Date(now - 7 * DAY_MS).toISOString() });
  const byKind = new Map(rows.map((row) => [row.kind, row]));
  const actions = (Object.keys(LATENCY_TARGETS_MS) as (keyof typeof LATENCY_TARGETS_MS)[]).map((kind) => {
    const { samples, failures, p90, p95, p99 } = timingFigures(byKind.get(kind));
    const targetMs = LATENCY_TARGETS_MS[kind];
    return { kind, targetMs, samples, failures, p90, p95, p99, rating: rateLatency({ samples, p90, p95, p99 }, targetMs) };
  });
  return { overall: overallRating(actions.map((action) => action.rating)), actions };
}

async function loadPlaybacks(db: Db, days: Days): Promise<Overview["playbacks"]> {
  const [daily, months] = await Promise.all([
    loadRows(db, "daily playbacks", "admin_daily_playbacks", days),
    loadRow(db, "the month's playbacks", "admin_playback_months", { p_today: days.p_to }),
  ]);
  return {
    daily: daily.map((row) => ({ day: row.day, plays: row.plays })),
    thisMonth: months?.this_month ?? 0,
    lastMonth: months?.last_month ?? 0,
  };
}

async function loadSpotifyOpens(db: Db, days: Days): Promise<Overview["spotifyOpens"]> {
  const [daily, months] = await Promise.all([
    loadRows(db, "daily Spotify opens", "admin_daily_spotify_opens", days),
    loadRow(db, "the month's Spotify opens", "admin_spotify_open_months", { p_today: days.p_to }),
  ]);
  return {
    daily: daily.map((row) => ({ day: row.day, opens: row.opens })),
    thisMonth: months?.this_month ?? 0,
    lastMonth: months?.last_month ?? 0,
  };
}

async function loadSuggestionFriends(db: Db, days: Days): Promise<Overview["suggestionFriends"]> {
  const [daily, totals] = await Promise.all([
    loadRows(db, "daily friends via suggestions", "admin_daily_suggestion_friends", days),
    loadRow(db, "friends via suggestions totals", "admin_suggestion_friend_totals", undefined as never),
  ]);
  return {
    daily: daily.map((row) => ({ day: row.day, requests: row.requests, accepted: row.accepted })),
    totalRequests: totals?.requests ?? 0,
    totalAccepted: totals?.accepted ?? 0,
  };
}

async function loadGifComments(db: Db, days: Days): Promise<Overview["gifComments"]> {
  const [rows, total] = await Promise.all([
    loadRows(db, "daily GIF comments", "admin_gif_comment_counts", days),
    loadRow(db, "the GIF comments total", "admin_gif_comment_total", undefined as never),
  ]);
  const daily = rows.map((row) => ({ day: row.day, gifComments: row.gif_comments }));
  const weekStart = shiftDay(days.p_to, -6);
  return {
    daily,
    lastWeek: sum(daily.filter((row) => row.day >= weekStart).map((row) => row.gifComments)),
    total: total?.gif_comments ?? 0,
  };
}

async function loadChurn(db: Db, latest: number): Promise<Overview["churn"]> {
  const churnAt = (what: string, revealAt: number) => loadRow(db, what, "admin_churn", { p_reveal_at: new Date(revealAt).toISOString() });
  const [row, weekAgo] = await Promise.all([churnAt("churn", latest), churnAt("last week's churn", latest - WEEK_MS)]);
  return {
    revealAt: latest,
    everPicked: row?.ever_picked ?? 0,
    active: row?.active ?? 0,
    atRisk: row?.at_risk ?? 0,
    churned: row?.churned ?? 0,
    cameBack: row?.came_back ?? 0,
    watchers: row?.watchers ?? 0,
    churnedWeekAgo: weekAgo?.churned ?? 0,
  };
}
