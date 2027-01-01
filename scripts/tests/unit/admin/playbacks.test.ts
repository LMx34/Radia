// Playbacks in the admin centre (src/features/admin/data.ts, overview.ts and
// users-table.ts): the Users table's "Playbacks" column, the Overview's
// "Playbacks" chart (plays per Brisbane day over the chosen 30 days / 90 days /
// All) and its "Playbacks this month" card, compared with last month.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAdminUsers, loadOverview } from "@/features/admin/data";
import { describeChange } from "@/features/admin/overview";
import { sortUsers } from "@/features/admin/users-table";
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

const userRow = (id: string, name: string, playbacks: number, createdAt: string) => ({
  user_id: id,
  display_name: name,
  sign_up_method: "email",
  created_at: createdAt,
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
  playbacks,
});

const USERS = [
  userRow("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Some", 12, "2026-11-26T03:00:00.000Z"),
  userRow("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Never", 0, "2026-12-01T09:30:00.000Z"),
  userRow("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Lots", 140, "2026-11-28T09:30:00.000Z"),
];

describe("the Users table's Playbacks column", () => {
  it("gives each person's playbacks from admin_users(), all time", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(rows.map((row) => ({ name: row.name, playbacks: row.playbacks }))).toEqual([
      { name: "Some", playbacks: 12 },
      { name: "Never", playbacks: 0 },
      { name: "Lots", playbacks: 140 },
    ]);
  });

  it("shows 0 for someone who has never played a preview, alongside people who have", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    const never = rows.find((row) => row.name === "Never");
    const some = rows.find((row) => row.name === "Some");
    expect({ never: never?.playbacks, some: some?.playbacks }).toEqual({ never: 0, some: 12 });
  });

  it("sorts by playbacks, largest first or smallest first, like the other number columns", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(sortUsers(rows, "playbacks", "desc").map((row) => row.name)).toEqual(["Lots", "Some", "Never"]);
    expect(sortUsers(rows, "playbacks", "asc").map((row) => row.name)).toEqual(["Never", "Some", "Lots"]);
  });
});

// 2:30pm on 31 December UTC is 12:30am on 1 January 2027 in Brisbane, so
// "today" is already the 1st there (and this month is January).
const JUST_AFTER_MIDNIGHT = new Date("2026-12-31T14:30:00.000Z");
// 1:59pm on 31 December UTC is 11:59pm the same day in Brisbane.
const JUST_BEFORE_MIDNIGHT = new Date("2026-12-31T13:59:00.000Z");

const argsOf = (name: string) => fake().callsFor(`rpc:${name}`).map((call) => call.args[0]);

function answerPlaybacks(daily: { day: string; plays: number }[], months: { this_month: number; last_month: number }) {
  fake().answer("rpc:admin_daily_playbacks", { data: daily });
  fake().answer("rpc:admin_playback_months", { data: [months] });
}

describe("loadOverview's playbacks", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUST_AFTER_MIDNIGHT);
    secretKey.used = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives plays per day, this month's total and last month's total", async () => {
    answerPlaybacks(
      [
        { day: "2026-12-30", plays: 4 },
        { day: "2026-12-31", plays: 0 },
        { day: "2027-01-01", plays: 2 },
      ],
      { this_month: 2, last_month: 57 },
    );
    const overview = await loadOverview("30");
    expect(overview.playbacks).toEqual({
      daily: [
        { day: "2026-12-30", plays: 4 },
        { day: "2026-12-31", plays: 0 },
        { day: "2027-01-01", plays: 2 },
      ],
      thisMonth: 2,
      lastMonth: 57,
    });
  });

  it("keeps days with no plays as zeros, and gives 0 for both months when nobody has played yet", async () => {
    answerPlaybacks(
      [
        { day: "2026-12-31", plays: 0 },
        { day: "2027-01-01", plays: 0 },
      ],
      { this_month: 0, last_month: 0 },
    );
    const overview = await loadOverview("30");
    expect(overview.playbacks).toEqual({
      daily: [
        { day: "2026-12-31", plays: 0 },
        { day: "2027-01-01", plays: 0 },
      ],
      thisMonth: 0,
      lastMonth: 0,
    });
  });

  it("asks for the last 30 Brisbane days, ending today, for the 30-day chart", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(argsOf("admin_daily_playbacks")).toEqual([{ p_from: "2026-12-03", p_to: "2027-01-01" }]);
  });

  it("asks for the last 90 Brisbane days for the 90-day chart", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    await loadOverview("90");
    expect(argsOf("admin_daily_playbacks")).toEqual([{ p_from: "2026-10-04", p_to: "2027-01-01" }]);
  });

  it("asks from the first playback day (no start date) for All", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    await loadOverview("all");
    expect(argsOf("admin_daily_playbacks")).toEqual([{ p_from: null, p_to: "2027-01-01" }]);
  });

  it("uses the same dates as the Daily active users chart, in the same request", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    const activity = argsOf("admin_daily_activity");
    expect(activity).toHaveLength(3);
    expect(argsOf("admin_daily_playbacks")).toEqual(activity);
  });

  it("asks for the month totals with today's Brisbane date, whatever the chart's period", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    expect(argsOf("admin_playback_months")).toEqual([
      { p_today: "2027-01-01" },
      { p_today: "2027-01-01" },
      { p_today: "2027-01-01" },
    ]);
  });

  it("counts 11:59pm in Brisbane as that day", async () => {
    vi.setSystemTime(JUST_BEFORE_MIDNIGHT);
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(argsOf("admin_daily_playbacks")).toEqual([{ p_from: "2026-12-02", p_to: "2026-12-31" }]);
    expect(argsOf("admin_playback_months")).toEqual([{ p_today: "2026-12-31" }]);
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    answerPlaybacks([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(fake().wasCalled("rpc:admin_daily_playbacks")).toBe(true);
    expect(fake().wasCalled("rpc:admin_playback_months")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  // Whether loadOverview threw, without letting a resolved stub crash the test.
  const outcomeOf = () =>
    loadOverview("30").then(
      (overview) => ({ resolvedWith: overview }),
      (thrown: unknown) => thrown,
    );

  it("throws (so the page says it couldn't load the overview) when the daily playbacks fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_daily_playbacks", { error: { code: "42501", message: "Admins only" } });
    fake().answer("rpc:admin_playback_months", { data: [{ this_month: 0, last_month: 0 }] });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_daily_playbacks")).toBe(true);
  });

  it("throws when the month totals fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_daily_playbacks", { data: [] });
    fake().answer("rpc:admin_playback_months", { error: { code: "42501", message: "Admins only" } });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_playback_months")).toBe(true);
  });
});

describe("describeChange", () => {
  it("shows a rise as ▲ and the difference, for the better", () => {
    expect(describeChange(14 - 9)).toEqual({ text: "▲ 5", tone: "better" });
    expect(describeChange(4 - 0)).toEqual({ text: "▲ 4", tone: "better" });
  });

  it("shows a fall as ▼ and the difference, for the worse", () => {
    expect(describeChange(3 - 10)).toEqual({ text: "▼ 7", tone: "worse" });
    expect(describeChange(0 - 6)).toEqual({ text: "▼ 6", tone: "worse" });
  });

  it("says 'No change' when they're equal, including no playbacks at all", () => {
    expect(describeChange(5 - 5)).toEqual({ text: "No change", tone: "neutral" });
    expect(describeChange(0)).toEqual({ text: "No change", tone: "neutral" });
  });

  it("puts the unit after the number", () => {
    expect(describeChange(12, " pts")).toEqual({ text: "▲ 12 pts", tone: "better" });
  });
});
