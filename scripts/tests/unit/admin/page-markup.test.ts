// The whole of each admin page, for set figures, compared with the outlines
// in ./expected (one element a line, see ./outline.ts): the same elements,
// text, attributes and links in the same order, with the same set of classes
// on each. The outlines were taken from the pages before the admin centre's
// code was reorganised, so they say what mustn't change. "When people use
// Radia" came later, and is written there by its words alone (./heatmap.ts).
//
// Only the database (./database.ts), the admin check, next/link,
// next/navigation, Recharts (./recharts.ts) and the clock are stand-ins.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { activityOf, gifsOf, heatmapOf, MIX, NOTIFICATIONS, NOW, opensOf, OVERVIEW, PERFORMANCE, playbacksOf, PROMPT_IDS, suggestionsOf, USERS } from "./figures";
import { withPlainHeatmap } from "./heatmap";
import { outline, plainTimes } from "./outline";
import { withoutSchedule } from "./schedule";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: OverviewPage } = await import("@/app/admin/page");
const { default: UsersPage } = await import("@/app/admin/users/page");
const { default: PerformancePage } = await import("@/app/admin/performance/page");
const { default: MixPage } = await import("@/app/admin/mix/page");
const { default: NotificationsPage } = await import("@/app/admin/notifications/page");

const expected = (name: string) => plainTimes(readFileSync(new URL(`./expected/${name}.txt`, import.meta.url), "utf8").replaceAll("\r\n", "\n").trimEnd());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the Overview's markup", () => {
  it("is unchanged with a full set of figures", async () => {
    database.answers(OVERVIEW);
    expect(plainTimes(outline(withPlainHeatmap(await drawPage(OverviewPage))))).toBe(expected("overview"));
  });

  it("is unchanged over all time with a short history, nobody to measure and no retention figures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database.answers({
      ...OVERVIEW,
      admin_user_totals: [{ total_users: 1 }],
      admin_daily_activity: activityOf([1]),
      admin_pick_rate: [{ eligible: 0, picked: 0 }],
      admin_timing_summary: [],
      admin_daily_playbacks: playbacksOf([0, 2]),
      admin_daily_spotify_opens: opensOf([]),
      admin_daily_suggestion_friends: suggestionsOf([]),
      admin_gif_comment_counts: gifsOf([]),
      admin_usage_heatmap: heatmapOf({}, null),
      admin_users: USERS.slice(2),
      admin_churn: [{ ever_picked: 0, active: 0, at_risk: 0, churned: 0, came_back: 0, watchers: 0 }],
    });
    database.fail("admin_cohorts", { code: "57014", message: "Too slow" });
    expect(plainTimes(outline(withPlainHeatmap(await drawPage(OverviewPage, { range: "all" }))))).toBe(expected("overview-short-history"));
  });
});

describe("the Users page's markup", () => {
  it("is unchanged with people of every kind", async () => {
    database.answers({ admin_users: USERS });
    expect(plainTimes(outline(await drawPage(UsersPage)))).toBe(expected("users"));
  });

  it("is unchanged with nobody to show", async () => {
    database.answers({ admin_users: [] });
    expect(plainTimes(outline(await drawPage(UsersPage)))).toBe(expected("users-nobody"));
  });
});

describe("the Performance page's markup", () => {
  it("is unchanged with a full set of timings", async () => {
    database.answers(PERFORMANCE);
    expect(plainTimes(outline(await drawPage(PerformancePage)))).toBe(expected("performance"));
  });

  it("is unchanged with timings but nothing to break them down by", async () => {
    database.answers({ ...PERFORMANCE, admin_timing_daily: [], admin_timing_breakdown: [] });
    expect(plainTimes(outline(await drawPage(PerformancePage, { period: "30" })))).toBe(expected("performance-no-breakdowns"));
  });
});

// Around the prompt schedule, which has its own tests (mix-schedule-*.test.ts).
describe("the Midweek Mix page's markup", () => {
  it("is unchanged with every prompt, the latest still open", async () => {
    database.answers(MIX);
    expect(plainTimes(outline(withoutSchedule(await drawPage(MixPage))))).toBe(expected("mix"));
  });

  it("is unchanged with one prompt chosen", async () => {
    database.answers(MIX);
    expect(plainTimes(outline(withoutSchedule(await drawPage(MixPage, { prompt: PROMPT_IDS[2] }))))).toBe(expected("mix-one-prompt"));
  });

  it("is unchanged with a prompt from before tracking chosen", async () => {
    database.answers(MIX);
    expect(plainTimes(outline(withoutSchedule(await drawPage(MixPage, { prompt: PROMPT_IDS[0] }))))).toBe(expected("mix-untracked-prompt"));
  });

  it("is unchanged with no prompts yet", async () => {
    database.answers({ ...MIX, admin_mix_prompts: [] });
    expect(plainTimes(outline(withoutSchedule(await drawPage(MixPage))))).toBe(expected("mix-no-prompts"));
  });
});

describe("the Notifications page's markup", () => {
  it("is unchanged with a full set of figures", async () => {
    database.answers(NOTIFICATIONS);
    expect(plainTimes(outline(await drawPage(NotificationsPage)))).toBe(expected("notifications"));
  });

  it("is unchanged with no accounts", async () => {
    const none = Object.fromEntries(Object.keys(NOTIFICATIONS.admin_notification_stats[0]).map((name) => [name, 0]));
    database.answers({ admin_notification_stats: [none] });
    expect(plainTimes(outline(await drawPage(NotificationsPage)))).toBe(expected("notifications-no-accounts"));
  });
});
