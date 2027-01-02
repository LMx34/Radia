// Radia's figures as the real functions would give them, whatever day it is,
// for the weekly report's tests. Every function answers the app's server only
// (nobody is logged in while a report is written), and from its arguments, so
// it doesn't matter how the app asks.
//
// By default it's Monday 4 January 2027, 1:30pm in Brisbane, and Radia
// began on 26 November 2026. What mustn't be used is made easy to spot:
// UPCOMING is who has picked for the reveal still to come, and TODAY is the
// day that isn't over.
import { database, type Client, type Result } from "./database";

type Args = Record<string, unknown>;
const DAY = 86_400_000;
const WEEK = 7 * DAY;

export const brisbane = (time: string) => Date.parse(`${time}:00+10:00`);
export const NOW = brisbane("2027-01-04T13:30");
export const REVEAL = brisbane("2027-01-03T13:00");
export const REVEAL_DATE = "2027-01-03";
export const LAST_REVEAL_DATE = "2026-12-27";

export const UPCOMING = { eligible: 88_801, picked: 77_701 };
export const TODAY = { people: 66_601, visits: 66_602, plays: 66_603 };
export const OPEN_MIX = { prompt: "A prompt that's still open", answers: 55_501 };
const NAME = "Wilhelmina Secret";
export const SECRETS = [NAME, "wilhelmina@example.com"];

const dayOf = (instant: number) => new Date(instant + 10 * 3_600_000).toISOString().slice(0, 10);
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Array.from({ length: Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY + 1) }, (_, index) => shift(from, index));

// Monday 21 to Sunday 27 December, then Monday 28 December to Sunday 3 January.
const PEOPLE = [8, 9, 7, 10, 8, 9, 12, 10, 12, 11, 13, 14, 9, 15]; // 9 a day, then 12 a day
const VISITS = [16, 17, 15, 16, 18, 14, 16, 20, 22, 21, 23, 24, 19, 25]; // 112, then 154
const PLAYS = [20, 21, 19, 20, 22, 18, 21, 29, 30, 28, 31, 27, 29, 29]; // 141, then 203
const FIRST_LISTED = "2026-12-21";
export const peopleOn = (day: string) => PEOPLE[(Date.parse(day) - Date.parse(FIRST_LISTED)) / DAY] ?? 6;

// How many picked at the reveal so many weeks before 3 January 2027.
export const picksAt = (weeks: number) => ({ eligible: 60 - 4 * weeks, picked: 45 - 3 * weeks });
export const againAt = (weeks: number) => ({ previous_picked: 42 - 3 * weeks, picked_again: 35 - 3 * weeks });

// The Tuesdays of the Midweek Mixes, and how many answered.
export const MIXES: [opensOn: string, answers: number][] = [["2026-12-01", 101], ["2026-12-08", 102], ["2026-12-15", 103], ["2026-12-22", 104], ["2026-12-29", 105], ["2027-01-05", OPEN_MIX.answers]];

const ok = (data: unknown[]): Result => ({ data, error: null });
const refused: Result = { data: null, error: { code: "42501", message: "Admins only" } };

export function fillWorld({ launch = "2026-11-26", mixes = MIXES }: { launch?: string; mixes?: typeof MIXES } = {}) {
  const today = () => dayOf(Date.now());
  const handle = (name: string, answer: (args: Args) => Result) => database.handle(name, (args, by: Client) => (by === "server" ? answer(args) : refused));
  const rows = (name: string, answer: unknown[] | ((args: Args) => unknown[])) => handle(name, (args) => ok(typeof answer === "function" ? answer(args) : answer));
  // A row for each day asked for, as the real functions give, with nothing
  // from before Radia began. Without a first day, it's the first there is.
  const daily = (name: string, row: (day: string, index: number) => object, nothing: object) =>
    rows(name, ({ p_from, p_to }) => daysBetween(String(p_from ?? launch), String(p_to)).map((day) => ({ day, ...(day < launch ? nothing : row(day, (Date.parse(day) - Date.parse(FIRST_LISTED)) / DAY)) })));
  const weeksBefore = (reveal: unknown) => Math.round((REVEAL - Date.parse(String(reveal))) / WEEK);
  const existed = (weeks: number) => dayOf(REVEAL - weeks * WEEK) >= launch;

  // 43 accounts: 5 from the last 7 complete days, 8 from the 7 before, and 30 from the start.
  const joined = [...Array<string>(30).fill(launch), ...Array<string>(8).fill("2026-12-23"), ...Array<string>(5).fill("2026-12-30")];
  const accounts = () => joined.map((day) => brisbane(`${day}T18:00`)).filter((at) => at <= Date.now());
  const since = (days: number) => accounts().filter((at) => at >= Date.now() - days * DAY).length;

  rows("admin_pick_rate", ({ p_reveal_at }) => {
    const weeks = weeksBefore(p_reveal_at);
    if (Date.parse(String(p_reveal_at)) > Date.now()) return [UPCOMING];
    return [existed(weeks) ? picksAt(weeks) : { eligible: 0, picked: 0 }];
  });
  handle("admin_retention_weeks", ({ p_latest, p_weeks }) => {
    if (Date.parse(String(p_latest)) > Date.now() || Number(p_weeks) < 1 || Number(p_weeks) > 26) return { data: null, error: { code: "22023", message: "Not those weeks" } };
    const latest = weeksBefore(p_latest);
    return ok(
      Array.from({ length: Number(p_weeks) }, (_, index) => latest + Number(p_weeks) - 1 - index).map((weeks) => ({
        reveal_at: new Date(REVEAL - weeks * WEEK).toISOString(),
        ...(existed(weeks + 1) ? againAt(weeks) : { previous_picked: 0, picked_again: 0 }),
        new_accounts: 0, new_picked: 0, picked: existed(weeks) ? picksAt(weeks).picked : 0, opened: null, tracked_since: null,
      })),
    );
  });
  daily("admin_daily_activity", (day, index) => (day === today() ? { active_users: TODAY.people, visits: TODAY.visits } : { active_users: peopleOn(day), visits: VISITS[index] ?? 10 }), { active_users: 0, visits: 0 });
  daily("admin_daily_playbacks", (day, index) => ({ plays: day === today() ? TODAY.plays : (PLAYS[index] ?? 11) }), { plays: 0 });
  rows("admin_user_totals", () => [{ total_users: accounts().length, new_users_7d: since(7), new_users_30d: since(30) }]);
  // The Users page's function holds names, so the server is refused it, as
  // the real one does. It has each day's new accounts instead.
  handle("admin_users", () => refused);
  rows("agent_join_days", () => {
    const days = accounts().map(dayOf);
    return [...new Set(days)].sort().map((day) => ({ day, accounts: days.filter((one) => one === day).length }));
  });
  rows("admin_mix_prompts", () =>
    mixes.flatMap(([opensOn, answers]) => {
      const opens = brisbane(`${opensOn}T00:00`);
      if (opens > Date.now()) return [];
      return [{
        prompt_id: `10000000-0000-4000-8000-${opensOn.replaceAll("-", "").padStart(12, "0")}`, opens_on: opensOn, prompt: answers === OPEN_MIX.answers ? OPEN_MIX.prompt : `The prompt of ${opensOn}`,
        opens_at: new Date(opens).toISOString(), closes_at: new Date(opens + 4 * DAY - 1000).toISOString(), tracking: "full", eligible: answers * 2, answers, opened: answers + 20, viewers_who_opened: 1, views: 2, listens: 3,
        comments: 4, commenters: 1, spotify_opens: 1, answers_day_1: answers, answers_day_2: 0, answers_day_3: 0, answers_day_4: 0, answers_final_6h: 0, avg_views_per_answer: 1, avg_reach_percent: 10,
      }];
    }),
  );

  const timings = { samples: 720, failures: 3, p50: 310, p90: 640, p95: 730, p99: 910 };
  daily("admin_timing_daily", () => timings, { samples: 0, failures: 0, p50: null, p90: null, p95: null, p99: null });
  rows("admin_timing_breakdown", [{ detail: null, ...timings, samples: 719 }]);
  rows("admin_notification_stats", [{
    people: 148, confirmed: 126, later: 7, declined: 6, no_answer: 9, lost: 2, devices_apple: 81, devices_google: 44, devices_other: 3,
    off_reminder: 4, off_reveal: 1, off_friend_request: 2, off_request_accepted: 2, off_comment: 3, off_mix: 5,
  }]);
  rows("admin_feedback_summary", [{ responses: 612, enjoyment_count: 409, ease_count: 388, recommend_count: 277, enjoyment_average: 4.3, ease_average: 3.6, recommend_average: 7.9 }]);

  // The rest of what the dashboard's own loaders ask for.
  for (const name of ["admin_cohorts", "admin_timing_summary", "admin_daily_spotify_opens", "admin_daily_suggestion_friends", "admin_gif_comment_counts", "admin_daily_golden_records", "admin_golden_record_weeks"]) rows(name, []);
  rows("admin_playback_months", [{ this_month: 0, last_month: 0 }]);
  rows("admin_spotify_open_months", [{ this_month: 0, last_month: 0 }]);
  rows("admin_suggestion_friend_totals", [{ requests: 0, accepted: 0 }]);
  rows("admin_gif_comment_total", [{ gif_comments: 0 }]);
  rows("admin_golden_record_months", [{ this_month: 347, last_month: 0 }]);
  rows("admin_churn", [{ ever_picked: 0, active: 0, at_risk: 0, churned: 0, came_back: 0, watchers: 0 }]);
}
