// A group's streak (getGroupStreak in src/features/streaks/streaks.ts): the
// revealed weeks in a row in which every member picked. The database
// (group_streak) does the counting and decides who may know it; these check
// what's asked for, and that a failure shows no streak rather than breaking
// the group page.
import { describe, expect, it, vi } from "vitest";
import { getGroupStreak } from "@/features/streaks/streaks";
import { fake } from "../support/fake-supabase";

const times = vi.hoisted(() => ({
  previous: Date.parse("2026-12-06T03:00:00Z"),
  next: Date.parse("2026-12-13T03:00:00Z"),
  testEveryMinutes: null as number | null,
}));
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: times.next - 60_000, ...times }),
}));

const GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("a group's streak", () => {
  it("asks about that group, counting back from the latest reveal a week at a time", async () => {
    fake().answer("rpc:group_streak", { data: 3 });
    await getGroupStreak(GROUP);
    expect(fake().argsOf("rpc:group_streak", "rpc")).toEqual([
      { p_group: GROUP, latest: new Date(times.previous).toISOString(), step: "7 days" },
    ]);
  });

  it("gives the number the database counted", async () => {
    fake().answer("rpc:group_streak", { data: 4 });
    expect(await getGroupStreak(GROUP)).toBe(4);
  });

  it("steps by the test mode's minutes on the dev server", async () => {
    times.testEveryMinutes = 3;
    try {
      fake().answer("rpc:group_streak", { data: 5 });
      const streak = await getGroupStreak(GROUP);
      expect(fake().argsOf("rpc:group_streak", "rpc")).toEqual([
        { p_group: GROUP, latest: new Date(times.previous).toISOString(), step: "3 minutes" },
      ]);
      expect(streak).toBe(5);
    } finally {
      times.testEveryMinutes = null;
    }
  });

  it("shows no streak (0) rather than breaking the page when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:group_streak", { error: { code: "XX000", message: "boom" } });
    const streak = await getGroupStreak(GROUP);
    expect(fake().wasCalled("rpc:group_streak")).toBe(true);
    expect(streak).toBe(0);
  });

  it("gives 0 for an id the database refuses as invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:group_streak", { error: { code: "22P02", message: "invalid input syntax for type uuid" } });
    const streak = await getGroupStreak("not-a-group");
    expect(fake().argsOf("rpc:group_streak", "rpc")).toEqual([expect.objectContaining({ p_group: "not-a-group" })]);
    expect(streak).toBe(0);
  });
});
