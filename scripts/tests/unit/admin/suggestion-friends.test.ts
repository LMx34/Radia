// "Friends via suggestions" in the admin centre's Overview
// (loadOverview in src/features/admin/data.ts): accepted suggestion
// friendships and requests sent from suggestions, per Brisbane day over the
// chosen 30 days / 90 days / All (admin_daily_suggestion_friends), and the
// all-time totals (admin_suggestion_friend_totals).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverview } from "@/features/admin/data";
import { fake } from "../support/fake-supabase";

// The secret-key client must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

// 2:30pm on 31 December UTC is 12:30am on 1 January 2027 in Brisbane, so
// "today" is already the 1st there.
const JUST_AFTER_MIDNIGHT = new Date("2026-12-31T14:30:00.000Z");
// 1:59pm on 31 December UTC is 11:59pm the same day in Brisbane.
const JUST_BEFORE_MIDNIGHT = new Date("2026-12-31T13:59:00.000Z");

const DAILY = "admin_daily_suggestion_friends";
const TOTALS = "admin_suggestion_friend_totals";
const argsOf = (name: string) => fake().callsFor(`rpc:${name}`).map((call) => call.args[0]);

function answerSuggestionFriends(
  daily: { day: string; requests: number; accepted: number }[],
  totals: { requests: number; accepted: number },
) {
  fake().answer(`rpc:${DAILY}`, { data: daily });
  fake().answer(`rpc:${TOTALS}`, { data: [totals] });
}

describe("loadOverview's friends via suggestions", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUST_AFTER_MIDNIGHT);
    secretKey.used = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives requests sent and friendships accepted per day, and the all-time totals", async () => {
    answerSuggestionFriends(
      [
        { day: "2026-12-30", requests: 4, accepted: 1 },
        { day: "2026-12-31", requests: 0, accepted: 2 },
        { day: "2027-01-01", requests: 3, accepted: 0 },
      ],
      { requests: 41, accepted: 17 },
    );
    const overview = await loadOverview("30");
    expect(overview.suggestionFriends).toEqual({
      daily: [
        { day: "2026-12-30", requests: 4, accepted: 1 },
        { day: "2026-12-31", requests: 0, accepted: 2 },
        { day: "2027-01-01", requests: 3, accepted: 0 },
      ],
      totalRequests: 41,
      totalAccepted: 17,
    });
  });

  it("keeps days with none as zeros, and gives totals of 0 when nothing has been recorded yet", async () => {
    answerSuggestionFriends(
      [
        { day: "2026-12-31", requests: 0, accepted: 0 },
        { day: "2027-01-01", requests: 0, accepted: 0 },
      ],
      { requests: 0, accepted: 0 },
    );
    const overview = await loadOverview("30");
    expect(overview.suggestionFriends).toEqual({
      daily: [
        { day: "2026-12-31", requests: 0, accepted: 0 },
        { day: "2027-01-01", requests: 0, accepted: 0 },
      ],
      totalRequests: 0,
      totalAccepted: 0,
    });
  });

  it("keeps the suggestion figures apart from the Spotify opens", async () => {
    answerSuggestionFriends([{ day: "2027-01-01", requests: 5, accepted: 2 }], { requests: 9, accepted: 4 });
    fake().answer("rpc:admin_daily_spotify_opens", { data: [{ day: "2027-01-01", opens: 50 }] });
    fake().answer("rpc:admin_spotify_open_months", { data: [{ this_month: 50, last_month: 70 }] });
    const overview = await loadOverview("30");
    expect(overview.suggestionFriends).toEqual({
      daily: [{ day: "2027-01-01", requests: 5, accepted: 2 }],
      totalRequests: 9,
      totalAccepted: 4,
    });
    expect(overview.spotifyOpens).toEqual({ daily: [{ day: "2027-01-01", opens: 50 }], thisMonth: 50, lastMonth: 70 });
  });

  it("asks for the last 30 Brisbane days, ending today, for the 30-day chart", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    await loadOverview("30");
    expect(argsOf(DAILY)).toEqual([{ p_from: "2026-12-03", p_to: "2027-01-01" }]);
  });

  it("asks for the last 90 Brisbane days for the 90-day chart", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    await loadOverview("90");
    expect(argsOf(DAILY)).toEqual([{ p_from: "2026-10-04", p_to: "2027-01-01" }]);
  });

  it("asks from the first day with a record (no start date) for All", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    await loadOverview("all");
    expect(argsOf(DAILY)).toEqual([{ p_from: null, p_to: "2027-01-01" }]);
  });

  it("uses the same dates as the other daily charts, for every period", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    const playbacks = argsOf("admin_daily_playbacks");
    expect(playbacks).toHaveLength(3);
    expect(argsOf(DAILY)).toEqual(playbacks);
  });

  it("asks for the all-time totals once per load, whatever the chart's period", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    expect(fake().callsFor(`rpc:${TOTALS}`)).toHaveLength(3);
  });

  it("counts 11:59pm in Brisbane as that day", async () => {
    vi.setSystemTime(JUST_BEFORE_MIDNIGHT);
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    await loadOverview("30");
    expect(argsOf(DAILY)).toEqual([{ p_from: "2026-12-02", p_to: "2026-12-31" }]);
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    answerSuggestionFriends([], { requests: 0, accepted: 0 });
    await loadOverview("30");
    expect(fake().wasCalled(`rpc:${DAILY}`)).toBe(true);
    expect(fake().wasCalled(`rpc:${TOTALS}`)).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  // Whether loadOverview threw, without letting a resolved stub crash the test.
  const outcomeOf = () =>
    loadOverview("30").then(
      (overview) => ({ resolvedWith: overview }),
      (thrown: unknown) => thrown,
    );

  it("throws (so the page says it couldn't load the overview) when the daily figures fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(`rpc:${DAILY}`, { error: { code: "42501", message: "Admins only" } });
    fake().answer(`rpc:${TOTALS}`, { data: [{ requests: 0, accepted: 0 }] });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled(`rpc:${DAILY}`)).toBe(true);
  });

  it("throws when the totals fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(`rpc:${DAILY}`, { data: [] });
    fake().answer(`rpc:${TOTALS}`, { error: { code: "42501", message: "Admins only" } });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled(`rpc:${TOTALS}`)).toBe(true);
  });
});
