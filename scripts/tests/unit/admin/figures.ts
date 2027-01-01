// What the pretend database (./database.ts) answers in the admin centre's page
// tests: one set of figures for every function the pages use, as of NOW. Each
// number is different from its neighbours, so a value in the wrong place shows.

const DAY = 86_400_000;
const WEEK = 7 * DAY;

// Wednesday 16 December 2026, midday in Brisbane. The latest reveal was
// Sunday 13 December at 1pm, and the next is Sunday 20 December.
export const NOW = Date.parse("2026-12-16T02:00:00.000Z");
export const LATEST_REVEAL = Date.parse("2026-12-13T03:00:00.000Z");
export const NEXT_REVEAL = LATEST_REVEAL + WEEK;
export const iso = (instant: number) => new Date(instant).toISOString();
// The reveal so many weeks before the latest one.
export const revealBefore = (weeks: number) => LATEST_REVEAL - weeks * WEEK;

// A row per Brisbane day, ending today, from a list of values.
export function daily<T extends object>(values: readonly (readonly number[])[], row: (...numbers: number[]) => T) {
  const first = Date.parse("2026-12-16T00:00:00.000Z") - (values.length - 1) * DAY;
  return values.map((numbers, index) => ({ day: iso(first + index * DAY).slice(0, 10), ...row(...numbers) }));
}
export const activityOf = (values: number[]) => daily(values.map((value) => [value]), (value) => ({ active_users: value, visits: value * 2 + 1 }));
export const playbacksOf = (values: number[]) => daily(values.map((value) => [value]), (plays) => ({ plays }));
export const opensOf = (values: number[]) => daily(values.map((value) => [value]), (opens) => ({ opens }));
export const suggestionsOf = (values: [requests: number, accepted: number][]) => daily(values, (requests, accepted) => ({ requests, accepted }));
export const gifsOf = (values: number[]) => daily(values.map((value) => [value]), (gif_comments) => ({ gif_comments }));
// The 168 rows admin_usage_heatmap gives: by weekday (1 is Monday), then hour,
// with nobody in a view that isn't given.
type HourCount = (weekday: number, hour: number) => number;
export const heatmapOf = ({ visits = () => 0, picks = () => 0, mix = () => 0 }: { visits?: HourCount; picks?: HourCount; mix?: HourCount }, visitsSince: string | null) =>
  Array.from({ length: 7 * 24 }, (_, index) => {
    const [weekday, hour] = [Math.floor(index / 24) + 1, index % 24];
    return { weekday, hour, visitors: visits(weekday, hour), pickers: picks(weekday, hour), mix_answerers: mix(weekday, hour), visits_since: visitsSince };
  });

// --- Users ---------------------------------------------------------------------------

export const userRow = (changes: Record<string, unknown>) => ({
  user_id: "00000000-0000-4000-8000-000000000000",
  display_name: "Nobody",
  sign_up_method: "email",
  created_at: "2026-12-15T22:00:00.000Z",
  last_seen_at: null,
  activity_score: 0,
  visits_7d: 0,
  visits_30d: 0,
  friends: 0,
  groups: 0,
  picks: 0,
  likes: 0,
  comments: 0,
  golden_given: 0,
  golden_received: 0,
  playbacks: 0,
  spotify_opens: 0,
  mix_answers: 0,
  mix_listens: 0,
  eligible_reveals: 0,
  eligible_picked: 0,
  recent_reveals: 0,
  recent_picked: 0,
  streak: 0,
  first_reveal_picked: null,
  tracked_picks: 0,
  tracked_opened: 0,
  reveals_since_pick: null,
  ...changes,
});

export const USERS = [
  // Every column filled in, each with its own value.
  userRow({
    user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    display_name: "Zoë Hart",
    sign_up_method: "google",
    created_at: "2026-11-26T15:30:00.000Z", // the 27th in Brisbane
    last_seen_at: "2026-12-15T23:05:00.000Z", // 9:05am on the 16th in Brisbane
    activity_score: 42.5,
    visits_7d: 5,
    visits_30d: 14,
    friends: 3,
    groups: 2,
    picks: 7,
    likes: 1234,
    comments: 11,
    golden_given: 9,
    golden_received: 13,
    playbacks: 19,
    spotify_opens: 4,
    mix_answers: 8,
    mix_listens: 16,
    eligible_reveals: 8,
    eligible_picked: 7,
    recent_reveals: 4,
    recent_picked: 3,
    streak: 6,
    first_reveal_picked: true,
    tracked_picks: 3,
    tracked_opened: 1,
    reveals_since_pick: 0,
  }),
  // Measured, but with nothing done: zeros rather than dashes.
  userRow({
    user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    display_name: "Ben",
    created_at: "2026-12-05T01:00:00.000Z",
    last_seen_at: "2026-12-09T04:00:00.000Z",
    visits_30d: 1,
    eligible_reveals: 2,
    recent_reveals: 2,
    first_reveal_picked: false,
    tracked_picks: 1,
  }),
  // Brand new, never seen, by a way of signing up the page has no name for.
  userRow({ user_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", display_name: "Cy", sign_up_method: "apple" }),
];

// --- Overview ------------------------------------------------------------------------

// Who picked, by how many weeks before the latest reveal (-1 is the upcoming one).
const PICKS: Record<number, { eligible: number; picked: number }> = {
  [-1]: { eligible: 41, picked: 9 },
  0: { eligible: 40, picked: 30 },
  1: { eligible: 36, picked: 18 },
  2: { eligible: 31, picked: 21 },
  3: { eligible: 25, picked: 24 },
  4: { eligible: 12, picked: 7 },
};
export const picksFor = ({ p_reveal_at }: Record<string, unknown>) => {
  const weeks = Math.round((LATEST_REVEAL - Date.parse(String(p_reveal_at))) / WEEK);
  return [PICKS[weeks] ?? { eligible: 0, picked: 0 }];
};

const timing = (kind: string, samples: number, failures: number, [p50, p90, p95, p99]: (number | null)[]) => ({ kind, samples, failures, p50, p90, p95, p99 });

export const OVERVIEW = {
  admin_user_totals: [{ total_users: 1284 }],
  admin_daily_activity: activityOf([3, 5, 4, 6, 9, 8, 7, 11, 12, 10, 14, 13, 16, 15, 17, 2]),
  admin_pick_rate: picksFor,
  admin_timing_summary: [
    timing("song-search", 210, 3, [410, 720, 940, 1310]), // good
    timing("people-search", 45, 0, [250, 640, 810, 990]), // bad
    timing("page-lcp", 12_900, 40, [900, 1900, 2200, 2480]), // excellent
    timing("page-ttfb", 60, 0, [120, 200, 260, 400]), // not a key action
  ],
  admin_daily_playbacks: playbacksOf([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 40, 6]),
  admin_playback_months: [{ this_month: 437, last_month: 1290 }],
  admin_daily_spotify_opens: opensOf([5, 0, 7, 3, 2]),
  admin_spotify_open_months: [{ this_month: 17, last_month: 63 }],
  admin_daily_suggestion_friends: suggestionsOf([[4, 1], [6, 5], [0, 0], [9, 2]]),
  admin_suggestion_friend_totals: [{ requests: 58, accepted: 26 }],
  admin_gif_comment_counts: gifsOf([50, 1, 2, 3, 4, 5, 6, 7]),
  admin_gif_comment_total: [{ gif_comments: 178 }],
  // Nobody visits before 6am, and 22 do at the busiest.
  admin_usage_heatmap: heatmapOf(
    {
      visits: (weekday, hour) => (hour < 6 ? 0 : (weekday * 7 + hour * 3) % 23),
      picks: (weekday, hour) => 30 + ((weekday + hour) % 11),
      mix: (weekday, hour) => 50 + ((weekday + hour) % 7),
    },
    "2026-12-02",
  ),
  admin_users: USERS,
  admin_churn: ({ p_reveal_at }: Record<string, unknown>) => [
    Date.parse(String(p_reveal_at)) === LATEST_REVEAL
      ? { ever_picked: 34, active: 22, at_risk: 5, churned: 7, came_back: 3, watchers: 4 }
      : { ever_picked: 33, active: 23, at_risk: 6, churned: 4, came_back: 1, watchers: 2 },
  ],
  admin_retention_weeks: [
    { reveal_at: iso(revealBefore(3)), previous_picked: 0, picked_again: 0, new_accounts: 13, new_picked: 12, picked: 24, opened: null, tracked_since: "2026-12-01T20:00:00.000Z" },
    { reveal_at: iso(revealBefore(2)), previous_picked: 24, picked_again: 17, new_accounts: 6, new_picked: 4, picked: 21, opened: null, tracked_since: "2026-12-01T20:00:00.000Z" },
    { reveal_at: iso(revealBefore(1)), previous_picked: 21, picked_again: 14, new_accounts: 0, new_picked: 0, picked: 18, opened: 16, tracked_since: "2026-12-01T20:00:00.000Z" },
    { reveal_at: iso(LATEST_REVEAL), previous_picked: 18, picked_again: 15, new_accounts: 4, new_picked: 1, picked: 30, opened: 27, tracked_since: "2026-12-01T20:00:00.000Z" },
  ],
  admin_cohorts: [
    { first_reveal_at: iso(revealBefore(2)), week: 1, accounts: 6, picked: 4 },
    { first_reveal_at: iso(revealBefore(2)), week: 2, accounts: 6, picked: 0 },
    { first_reveal_at: iso(revealBefore(2)), week: 3, accounts: 6, picked: 5 },
    { first_reveal_at: iso(LATEST_REVEAL), week: 1, accounts: 4, picked: 1 },
  ],
};

// --- Performance ----------------------------------------------------------------------

const [SONGS, PREVIEWS, FRIENDS, PAGES] = ["song-search", "preview-start", "people-search", "page-lcp"];

const timingDay = (day: string, samples: number, p50: number | null, p95: number | null) => ({ day, samples, failures: 0, p50, p90: p95, p95, p99: p95 });

export const PERFORMANCE = {
  // Nothing at all for the friend search.
  admin_timing_summary: [
    timing(SONGS, 210, 3, [410, 720, 940, 1310]),
    timing("song-search-server", 208, 0, [180, 260, 330, 470]),
    timing(PREVIEWS, 64, 1, [600, 1400, 1700, 2600]),
    timing("deezer-preview-server", 1, 0, [220, 221, 222, 223]),
    timing(PAGES, 12_900, 0, [900, 1900, 2200, 2480]),
    timing("page-ttfb", 60, 20, [120, 200, 260, 400]),
    timing("page-fcp", 0, 2, [null, null, null, null]),
  ],
  admin_timing_daily: ({ p_kind }: Record<string, unknown>) =>
    p_kind === SONGS
      ? [timingDay("2026-12-14", 90, 390, 910), timingDay("2026-12-15", 0, null, null), timingDay("2026-12-16", 1, 430, 980)]
      : p_kind === FRIENDS
        ? [timingDay("2026-12-16", 0, null, null)]
        : [timingDay("2026-12-15", 30, 700, 1600), timingDay("2026-12-16", 34, 500, 1800)],
  admin_timing_breakdown: ({ p_kind }: Record<string, unknown>) =>
    p_kind === PREVIEWS
      ? [
          { detail: "itunes", samples: 50, failures: 0, p50: 560, p90: 1200, p95: 1500, p99: 2100 },
          { detail: "deezer", samples: 12, failures: 1, p50: 800, p90: 1900, p95: 2300, p99: 2700 },
          { detail: "napster", samples: 1, failures: 0, p50: 610, p90: 611, p95: 612, p99: 613 },
          { detail: null, samples: 0, failures: 3, p50: null, p90: null, p95: null, p99: null },
        ]
      : [
          { detail: "/feed", samples: 700, failures: 0, p50: 950, p90: 2000, p95: 2300, p99: 2490 },
          { detail: null, samples: 200, failures: 50, p50: 870, p90: 1500, p95: 2060, p99: 2400 },
        ],
};

// --- Midweek Mix ----------------------------------------------------------------------

export const PROMPT_IDS = [1, 2, 3, 4].map((digit) => "00000000-0000-4000-8000-000000000000".replaceAll("0", String(digit)));

// Open from the start of its Tuesday to the end of its Friday, in Brisbane.
const promptRow = (id: string, opensOn: string, prompt: string, figures: Record<string, unknown>) => {
  const opens = Date.parse(`${opensOn}T00:00:00+10:00`);
  return { prompt_id: id, opens_on: opensOn, prompt, opens_at: iso(opens), closes_at: iso(opens + 4 * DAY - 1000), ...figures };
};

export const MIX = {
  admin_mix_prompts: [
    promptRow(PROMPT_IDS[0], "2026-11-24", "Your first concert", {
      tracking: "none", eligible: 20, answers: 5, opened: null, viewers_who_opened: null, views: 8, listens: null, comments: 3, commenters: 1, spotify_opens: null,
      answers_day_1: 2, answers_day_2: 3, answers_day_3: 0, answers_day_4: 0, answers_final_6h: 0, avg_views_per_answer: null, avg_reach_percent: null,
    }),
    promptRow(PROMPT_IDS[1], "2026-12-01", "A song for a rainy Sunday afternoon spent doing nothing in particular at all", {
      tracking: "partial", eligible: 25, answers: 10, opened: 12, viewers_who_opened: 7, views: 15, listens: 4, comments: 6, commenters: 3, spotify_opens: 2,
      answers_day_1: 4, answers_day_2: 3, answers_day_3: 2, answers_day_4: 1, answers_final_6h: 1, avg_views_per_answer: 1.5, avg_reach_percent: 55,
    }),
    promptRow(PROMPT_IDS[2], "2026-12-08", "Your summer anthem", {
      tracking: "full", eligible: 30, answers: 17, opened: 21, viewers_who_opened: 13, views: 33, listens: 11, comments: 9, commenters: 6, spotify_opens: 7,
      answers_day_1: 7, answers_day_2: 5, answers_day_3: 3, answers_day_4: 2, answers_final_6h: 2, avg_views_per_answer: 1.94117, avg_reach_percent: 58.33,
    }),
    // Still open.
    promptRow(PROMPT_IDS[3], "2026-12-15", "A song for a long drive", {
      tracking: "full", eligible: 32, answers: 8, opened: 19, viewers_who_opened: 4, views: 1012, listens: 10, comments: 5, commenters: 2, spotify_opens: 3,
      answers_day_1: 6, answers_day_2: 2, answers_day_3: 0, answers_day_4: 0, answers_final_6h: 0, avg_views_per_answer: 126.5, avg_reach_percent: 24.6,
    }),
  ],
  admin_mix_timeline: [
    { hour: "2026-12-07T14:00:00+00:00", opens: 1, answers: 0 },
    { hour: "2026-12-07T15:00:00+00:00", opens: 4, answers: 2 },
    { hour: "2026-12-07T16:00:00+00:00", opens: 0, answers: 1 },
  ],
  // This week (the last prompt above) and the next 8, all confirmed, so the
  // page has no warnings.
  admin_mix_schedule: Array.from({ length: 9 }, (_, index) => {
    const opens = Date.parse("2026-12-15T00:00:00+10:00") + index * WEEK;
    return {
      opens_on: iso(opens + 10 * 3_600_000).slice(0, 10),
      opens_at: iso(opens),
      closes_at: iso(opens + 4 * DAY - 1000),
      prompt: index === 0 ? "A song for a long drive" : `Planned prompt ${index}`,
      confirmed: true,
    };
  }),
};

// --- Notifications ----------------------------------------------------------------------

export const NOTIFICATIONS = {
  admin_notification_stats: [
    {
      people: 48, confirmed: 26, later: 9, declined: 2, no_answer: 11, lost: 1, devices_apple: 21, devices_google: 13, devices_other: 4,
      off_reminder: 5, off_reveal: 0, off_friend_request: 3, off_request_accepted: 6, off_comment: 8, off_mix: 7,
    },
  ],
};
