// Every loader behind the admin centre's pages (@/features/admin/data): which
// database functions it calls, with what and how many times; what it makes of
// their answers; that it only ever uses the logged-in person's own client;
// and that it throws and logs if any one of the calls fails, without logging
// anybody's name or figures.
//
// The database is a stand-in that answers by argument (./database.ts), so the
// order of the calls doesn't matter.
import { format } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHART_WEEKS,
  loadAdminUsers,
  loadMixPrompts,
  loadMixTimeline,
  loadNotificationStats,
  loadOverview,
  loadPerformance,
  loadRetention,
  parseActivityRange,
} from "@/features/admin/data";
import { database } from "./database";
import { iso, LATEST_REVEAL, MIX, NEXT_REVEAL, NOTIFICATIONS, NOW, OVERVIEW, PERFORMANCE, PROMPT_IDS, revealBefore, userRow, USERS } from "./figures";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.reset();
  database.answers({ ...OVERVIEW, ...MIX, ...NOTIFICATIONS });
});
afterEach(() => {
  vi.useRealTimers();
});

const call = (name: string, args: Record<string, unknown> = {}) => ({ name, args });
const expectCalls = (calls: { name: string; args: Record<string, unknown> }[]) => expect(database.sorted(database.calls)).toEqual(database.sorted(calls));

const pickRate = (revealAt: number) => call("admin_pick_rate", { p_reveal_at: iso(revealAt) });
const weeksBack = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => revealBefore(from + index));

// The calls the Overview always makes, for a period starting on `from`.
const overviewCalls = (from: string | null) => [
  call("admin_user_totals"),
  ...["admin_daily_activity", "admin_daily_playbacks", "admin_daily_spotify_opens", "admin_daily_suggestion_friends", "admin_gif_comment_counts"].map((name) =>
    call(name, { p_from: from, p_to: "2026-12-16" }),
  ),
  call("admin_playback_months", { p_today: "2026-12-16" }),
  call("admin_spotify_open_months", { p_today: "2026-12-16" }),
  call("admin_suggestion_friend_totals"),
  call("admin_gif_comment_total"),
  call("admin_users"),
  call("admin_timing_summary", { p_since: "2026-12-09T02:00:00.000Z" }),
  call("admin_churn", { p_reveal_at: iso(LATEST_REVEAL) }),
  call("admin_churn", { p_reveal_at: iso(revealBefore(1)) }),
  // The upcoming reveal, and the latest 8.
  pickRate(NEXT_REVEAL),
  ...weeksBack(0, 7).map(pickRate),
];

const performanceCalls = (from: string, since: string) => [
  call("admin_timing_summary", { p_since: since }),
  ...["song-search", "preview-start", "people-search", "page-lcp"].map((kind) => call("admin_timing_daily", { p_kind: kind, p_from: from, p_to: "2026-12-16" })),
  ...["preview-start", "page-lcp"].map((kind) => call("admin_timing_breakdown", { p_kind: kind, p_since: since })),
];

describe("what each loader asks the database", () => {
  it("asks for the users once, up to the latest reveal", async () => {
    await loadAdminUsers();
    expectCalls([call("admin_users", { p_latest: iso(LATEST_REVEAL) })]);
  });

  it("asks for the Midweek Mix prompts once", async () => {
    await loadMixPrompts();
    expectCalls([call("admin_mix_prompts")]);
  });

  it("asks for one prompt's timeline once", async () => {
    await loadMixTimeline(PROMPT_IDS[1]);
    expectCalls([call("admin_mix_timeline", { p_prompt_id: PROMPT_IDS[1] })]);
  });

  it("asks for the notification figures once", async () => {
    await loadNotificationStats();
    expectCalls([call("admin_notification_stats")]);
  });

  it("asks for the Overview's last 30 Brisbane days, and the latest 8 reveals", async () => {
    await loadOverview("30");
    expectCalls(overviewCalls("2026-11-17"));
  });

  it("asks for the reveals further back that 90 days needs", async () => {
    await loadOverview("90");
    // From 18 September: 13 reveals, the first on 20 September.
    expectCalls([...overviewCalls("2026-09-18"), ...weeksBack(8, 12).map(pickRate)]);
  });

  it("asks for all time with no start date, and for the reveals back to the first account", async () => {
    database.answer("admin_users", [userRow({ created_at: iso(revealBefore(9) - 1000) }), ...USERS]);
    await loadOverview("all");
    expectCalls([...overviewCalls(null), ...weeksBack(8, 9).map(pickRate)]);
  });

  it("asks for 26 reveals at most, however old the first account is", async () => {
    database.answer("admin_users", [userRow({ created_at: "2025-01-01T00:00:00.000Z" })]);
    await loadOverview("all");
    expectCalls([...overviewCalls(null), ...weeksBack(8, 25).map(pickRate)]);
    expect(CHART_WEEKS).toBe(26);
  });

  it.each([
    ["30", 4],
    ["90", 13],
    ["all", 26],
  ] as const)("asks for the retention weeks in the period and always 26 join weeks (range=%s)", async (range, weeks) => {
    await loadRetention(range);
    expectCalls([
      call("admin_retention_weeks", { p_latest: iso(LATEST_REVEAL), p_weeks: weeks }),
      call("admin_cohorts", { p_latest: iso(LATEST_REVEAL), p_weeks: 26 }),
    ]);
  });

  it.each([
    [7, "2026-12-10", "2026-12-09T14:00:00.000Z"],
    [30, "2026-11-17", "2026-11-16T14:00:00.000Z"],
    [90, "2026-09-18", "2026-09-17T14:00:00.000Z"],
  ] as const)("asks for the timings from the start of the first Brisbane day (%s days)", async (period, from, since) => {
    database.answers(PERFORMANCE);
    await loadPerformance(period);
    expectCalls(performanceCalls(from, since));
  });

  it("goes by Brisbane's day when it's still yesterday in UTC", async () => {
    vi.setSystemTime(new Date("2026-12-15T14:00:00.000Z")); // midnight as the 16th begins
    database.answers(PERFORMANCE);
    await loadPerformance(7);
    expectCalls(performanceCalls("2026-12-10", "2026-12-09T14:00:00.000Z"));
    vi.setSystemTime(new Date("2026-12-15T13:59:59.000Z"));
    database.reset();
    database.answers(OVERVIEW);
    await loadOverview("30");
    expect(database.argsFor("admin_daily_activity")).toEqual([{ p_from: "2026-11-16", p_to: "2026-12-15" }]);
    expect(database.argsFor("admin_playback_months")).toEqual([{ p_today: "2026-12-15" }]);
  });
});

describe("what loadOverview makes of the answers", () => {
  it("gives every figure from its own function", async () => {
    const overview = await loadOverview("30");
    const { activity, playbacks, spotifyOpens, suggestionFriends, gifComments, ...rest } = overview;
    expect(rest).toEqual({
      // Accounts made on 27 November, 5 December and 16 December in Brisbane.
      totals: { totalUsers: 1284, newUsers7d: 1, newUsersPrevious7d: 1, newUsers30d: 3, running: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3] },
      thisWeek: { eligible: 41, picked: 9, revealAt: NEXT_REVEAL },
      lastWeek: { eligible: 40, picked: 30, revealAt: LATEST_REVEAL },
      pickHistory: [null, null, null, 58, 96, 68, 50, 75].map((percent, index) => ({ revealAt: revealBefore(7 - index), percent })),
      weeklyPicks: [
        { revealAt: revealBefore(3), eligible: 25, picked: 24 },
        { revealAt: revealBefore(2), eligible: 31, picked: 21 },
        { revealAt: revealBefore(1), eligible: 36, picked: 18 },
        { revealAt: LATEST_REVEAL, eligible: 40, picked: 30 },
      ],
      latency: {
        overall: "bad",
        actions: [
          { kind: "song-search", targetMs: 1000, samples: 210, failures: 3, p90: 720, p95: 940, p99: 1310, rating: "good" },
          { kind: "people-search", targetMs: 600, samples: 45, failures: 0, p90: 640, p95: 810, p99: 990, rating: "bad" },
          { kind: "preview-start", targetMs: 1500, samples: 0, failures: 0, p90: null, p95: null, p99: null, rating: "no-data" },
          { kind: "page-lcp", targetMs: 2500, samples: 12_900, failures: 40, p90: 1900, p95: 2200, p99: 2480, rating: "excellent" },
        ],
      },
      churn: { revealAt: LATEST_REVEAL, everPicked: 34, active: 22, atRisk: 5, churned: 7, cameBack: 3, watchers: 4, churnedWeekAgo: 4 },
    });
    expect(activity).toHaveLength(16);
    expect(activity.slice(-2)).toEqual([
      { day: "2026-12-15", activeUsers: 17, visits: 35 },
      { day: "2026-12-16", activeUsers: 2, visits: 5 },
    ]);
    expect(playbacks.daily.slice(-2)).toEqual([{ day: "2026-12-15", plays: 40 }, { day: "2026-12-16", plays: 6 }]);
    expect([playbacks.daily.length, playbacks.thisMonth, playbacks.lastMonth]).toEqual([16, 437, 1290]);
    expect(spotifyOpens).toEqual({
      daily: [5, 0, 7, 3, 2].map((opens, index) => ({ day: `2026-12-${12 + index}`, opens })),
      thisMonth: 17,
      lastMonth: 63,
    });
    expect(suggestionFriends).toEqual({
      daily: [
        { day: "2026-12-13", requests: 4, accepted: 1 },
        { day: "2026-12-14", requests: 6, accepted: 5 },
        { day: "2026-12-15", requests: 0, accepted: 0 },
        { day: "2026-12-16", requests: 9, accepted: 2 },
      ],
      totalRequests: 58,
      totalAccepted: 26,
    });
    expect(gifComments).toEqual({
      daily: [50, 1, 2, 3, 4, 5, 6, 7].map((count, index) => ({ day: `2026-12-${String(9 + index).padStart(2, "0")}`, gifComments: count })),
      lastWeek: 28, // from 10 December
      total: 178,
    });
  });

  it("gives zeros, empty lists and no ratings when every answer is empty", async () => {
    database.reset(); // every function now answers null
    const nothing = { eligible: 0, picked: 0 };
    expect(await loadOverview("30")).toEqual({
      totals: { totalUsers: 0, newUsers7d: 0, newUsersPrevious7d: 0, newUsers30d: 0, running: [] },
      activity: [],
      thisWeek: { ...nothing, revealAt: NEXT_REVEAL },
      lastWeek: { ...nothing, revealAt: LATEST_REVEAL },
      pickHistory: weeksBack(0, 7).reverse().map((revealAt) => ({ revealAt, percent: null })),
      weeklyPicks: [],
      latency: {
        overall: "no-data",
        actions: Object.entries({ "song-search": 1000, "people-search": 600, "preview-start": 1500, "page-lcp": 2500 }).map(([kind, targetMs]) => ({
          kind, targetMs, samples: 0, failures: 0, p90: null, p95: null, p99: null, rating: "no-data",
        })),
      },
      playbacks: { daily: [], thisMonth: 0, lastMonth: 0 },
      spotifyOpens: { daily: [], thisMonth: 0, lastMonth: 0 },
      suggestionFriends: { daily: [], totalRequests: 0, totalAccepted: 0 },
      gifComments: { daily: [], lastWeek: 0, total: 0 },
      churn: { revealAt: LATEST_REVEAL, everPicked: 0, active: 0, atRisk: 0, churned: 0, cameBack: 0, watchers: 0, churnedWeekAgo: 0 },
    });
  });
});

describe("what the other loaders make of the answers", () => {
  it("gives each performance area its key action, its parts, its days and its breakdown", async () => {
    database.answers(PERFORMANCE);
    const { areas, ...rest } = await loadPerformance(7);
    expect(rest).toEqual({ period: 7, from: "2026-12-10", to: "2026-12-16" });
    const none = { samples: 0, failures: 0, p50: null, p90: null, p95: null, p99: null };
    const summary = areas.map(({ area, daily, breakdown, ...figures }) => ({ id: area.id, days: daily.length, details: breakdown?.map((row) => row.detail) ?? null, ...figures }));
    expect(summary).toEqual([
      {
        id: "song-search", days: 3, details: null, targetMs: 1000, rating: "good",
        key: { samples: 210, failures: 3, p50: 410, p90: 720, p95: 940, p99: 1310 },
        server: { samples: 208, failures: 0, p50: 180, p90: 260, p95: 330, p99: 470 },
        extras: [],
      },
      {
        id: "previews", days: 2, details: ["itunes", "deezer", "napster", null], targetMs: 1500, rating: "okay",
        key: { samples: 64, failures: 1, p50: 600, p90: 1400, p95: 1700, p99: 2600 },
        server: { samples: 1, failures: 0, p50: 220, p90: 221, p95: 222, p99: 223 },
        extras: [],
      },
      { id: "friend-search", days: 1, details: null, targetMs: 600, rating: "no-data", key: none, server: none, extras: [] },
      {
        id: "page-loads", days: 2, details: ["/feed", null], targetMs: 2500, rating: "excellent",
        key: { samples: 12_900, failures: 0, p50: 900, p90: 1900, p95: 2200, p99: 2480 },
        server: null,
        extras: [
          { kind: "page-ttfb", figures: { samples: 60, failures: 20, p50: 120, p90: 200, p95: 260, p99: 400 } },
          { kind: "page-fcp", figures: { ...none, failures: 2 } },
        ],
      },
    ]);
    expect(areas[0].daily).toEqual([
      { day: "2026-12-14", p50: 390, p95: 910, samples: 90 },
      { day: "2026-12-15", p50: null, p95: null, samples: 0 },
      { day: "2026-12-16", p50: 430, p95: 980, samples: 1 },
    ]);
    expect(areas[1].breakdown?.slice(-2)).toEqual([
      { detail: "napster", samples: 1, failures: 0, p50: 610, p90: 611, p95: 612, p99: 613 },
      { detail: null, samples: 0, failures: 3, p50: null, p90: null, p95: null, p99: null },
    ]);
  });

  it("gives the retention figures as numbers of people and moments", async () => {
    expect(await loadRetention("30")).toEqual({
      // The first week had nobody who'd picked before it.
      pickedAgain: [
        { revealAt: revealBefore(2), count: 17, outOf: 24 },
        { revealAt: revealBefore(1), count: 14, outOf: 21 },
        { revealAt: LATEST_REVEAL, count: 15, outOf: 18 },
      ],
      firstPicks: [
        { revealAt: revealBefore(3), count: 12, outOf: 13 },
        { revealAt: revealBefore(2), count: 4, outOf: 6 },
        { revealAt: revealBefore(1), count: 0, outOf: 0 },
        { revealAt: LATEST_REVEAL, count: 1, outOf: 4 },
      ],
      revealOpens: [
        { revealAt: revealBefore(1), count: 16, outOf: 18 },
        { revealAt: LATEST_REVEAL, count: 27, outOf: 30 },
      ],
      opensTrackedSince: Date.parse("2026-12-01T20:00:00.000Z"),
      cohorts: [
        { firstRevealAt: LATEST_REVEAL, accounts: 4, picked: [1] },
        { firstRevealAt: revealBefore(2), accounts: 6, picked: [4, 0, 5] },
      ],
    });
  });

  it("gives empty lists when an answer is empty", async () => {
    database.reset(); // every function now answers null
    expect(await loadAdminUsers()).toEqual([]);
    expect(await loadMixPrompts()).toEqual([]);
    expect(await loadMixTimeline(PROMPT_IDS[0])).toEqual([]);
    expect(await loadRetention("30")).toEqual({ pickedAgain: [], firstPicks: [], revealOpens: [], opensTrackedSince: null, cohorts: [] });
  });
});

describe("parseActivityRange", () => {
  it.each([
    [undefined, "30"],
    ["30", "30"],
    ["90", "90"],
    ["all", "all"],
    ["7", "30"],
    ["", "30"],
    [["90", "all"], "30"],
  ])("reads %j as %s", (value, range) => {
    expect(parseActivityRange(value)).toBe(range);
  });
});

// --- Privacy and failures ------------------------------------------------------------------

const LOADERS = {
  loadAdminUsers: () => loadAdminUsers(),
  loadMixPrompts: () => loadMixPrompts(),
  loadMixTimeline: () => loadMixTimeline(PROMPT_IDS[0]),
  loadNotificationStats: () => loadNotificationStats(),
  loadOverview: () => loadOverview("90"),
  loadRetention: () => loadRetention("30"),
  loadPerformance: () => loadPerformance(7),
};
type Loader = keyof typeof LOADERS;

describe("whose client the loaders use", () => {
  it.each(Object.keys(LOADERS) as Loader[])("%s uses the logged-in person's own, never the secret key", async (loader) => {
    if (loader === "loadPerformance") database.answers(PERFORMANCE);
    await LOADERS[loader]();
    expect(database.calls.length).toBeGreaterThan(0);
    expect(database.secretKeyUses).toBe(0);
  });
});

describe("a loader whose call fails", () => {
  const at = (revealAt: number) => (args: Record<string, unknown>) => args.p_reveal_at === iso(revealAt);
  const kind = (name: string) => (args: Record<string, unknown>) => args.p_kind === name;
  const CASES: [loader: Loader, name: string, which: string, when?: (args: Record<string, unknown>) => boolean][] = [
    ["loadAdminUsers", "admin_users", ""],
    ["loadMixPrompts", "admin_mix_prompts", ""],
    ["loadMixTimeline", "admin_mix_timeline", ""],
    ["loadNotificationStats", "admin_notification_stats", ""],
    ...[
      "admin_user_totals",
      "admin_daily_activity",
      "admin_timing_summary",
      "admin_daily_playbacks",
      "admin_playback_months",
      "admin_daily_spotify_opens",
      "admin_spotify_open_months",
      "admin_daily_suggestion_friends",
      "admin_suggestion_friend_totals",
      "admin_gif_comment_counts",
      "admin_gif_comment_total",
      "admin_users",
    ].map((name): [Loader, string, string] => ["loadOverview", name, ""]),
    ["loadOverview", "admin_churn", " for the latest reveal", at(LATEST_REVEAL)],
    ["loadOverview", "admin_churn", " for the reveal before", at(revealBefore(1))],
    ["loadOverview", "admin_pick_rate", " for the upcoming reveal", at(NEXT_REVEAL)],
    ["loadOverview", "admin_pick_rate", " for the latest reveal", at(LATEST_REVEAL)],
    ["loadOverview", "admin_pick_rate", " for one of the latest 8", at(revealBefore(5))],
    ["loadOverview", "admin_pick_rate", " for an older reveal", at(revealBefore(10))],
    ["loadRetention", "admin_retention_weeks", ""],
    ["loadRetention", "admin_cohorts", ""],
    ["loadPerformance", "admin_timing_summary", ""],
    ["loadPerformance", "admin_timing_daily", " for one area", kind("people-search")],
    ["loadPerformance", "admin_timing_breakdown", " for one area", kind("page-lcp")],
  ];

  // A word for what was being loaded, whatever the rest of the log line says.
  const ABOUT: Record<string, RegExp> = {
    admin_users: /user|account/i,
    admin_mix_prompts: /mix/i,
    admin_mix_timeline: /timeline/i,
    admin_notification_stats: /notification/i,
    admin_user_totals: /total|user|account/i,
    admin_daily_activity: /activity|active/i,
    admin_timing_summary: /timing|latency/i,
    admin_daily_playbacks: /playback/i,
    admin_playback_months: /playback/i,
    admin_daily_spotify_opens: /spotify/i,
    admin_spotify_open_months: /spotify/i,
    admin_daily_suggestion_friends: /suggestion/i,
    admin_suggestion_friend_totals: /suggestion/i,
    admin_gif_comment_counts: /gif/i,
    admin_gif_comment_total: /gif/i,
    admin_churn: /churn/i,
    admin_pick_rate: /pick/i,
    admin_retention_weeks: /retention/i,
    admin_cohorts: /join week|cohort/i,
    admin_timing_daily: /timing|latency/i,
    admin_timing_breakdown: /timing|latency/i,
  };

  it.each(CASES)("%s throws and logs why when %s fails%s", async (loader, name, _, when) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    if (loader === "loadPerformance") database.answers(PERFORMANCE);
    database.fail(name, { code: "42501", message: "Admins only" }, when);
    const outcome = await LOADERS[loader]().then(
      () => "loaded",
      (thrown: unknown) => thrown,
    );
    expect(outcome).toBeInstanceOf(Error);

    const logged = log.mock.calls.map((args) => format(...args)).join("\n");
    expect(logged).toContain("42501");
    expect(logged).toContain("Admins only");
    expect(logged).toMatch(ABOUT[name]);
    // Never anyone's name, or any of the figures the other calls gave.
    for (const user of USERS) expect(logged).not.toContain(user.display_name);
    for (const figure of [1284, 1290, 437, 12_900]) expect(logged).not.toMatch(new RegExp(`\\b${figure}\\b`));
  });
});
