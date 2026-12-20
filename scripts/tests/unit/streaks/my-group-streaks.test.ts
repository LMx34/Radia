// All of the caller's group streaks at once (getMyGroupStreaks in
// src/features/streaks/streaks.ts), for the group tags on the Feed and
// profiles and the groups list on People. The database (my_group_streaks)
// does the counting and gives only the caller's own groups; these check what's
// asked for, that it's one request, and that a failure shows no streaks
// rather than breaking the page.
import { describe, expect, it, vi } from "vitest";
import { getMyGroupStreaks } from "@/features/streaks/streaks";
import { fake } from "../support/fake-supabase";

const times = vi.hoisted(() => ({
  previous: Date.parse("2026-12-06T03:00:00Z"),
  next: Date.parse("2026-12-13T03:00:00Z"),
  testEveryMinutes: null as number | null,
}));
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: times.next - 60_000, ...times }),
}));

const SUNDAY_CLUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BAND = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NEW_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("your group streaks", () => {
  it("asks once, counting back from the latest reveal a week at a time", async () => {
    fake().answer("rpc:my_group_streaks", { data: [] });
    await getMyGroupStreaks();
    expect(fake().callsFor("rpc:my_group_streaks")).toHaveLength(1);
    expect(fake().argsOf("rpc:my_group_streaks", "rpc")).toEqual([
      { latest: new Date(times.previous).toISOString(), step: "7 days" },
    ]);
  });

  it("steps by the test mode's minutes on the dev server", async () => {
    times.testEveryMinutes = 2;
    try {
      fake().answer("rpc:my_group_streaks", { data: [{ group_id: SUNDAY_CLUB, streak: 6 }] });
      const streaks = await getMyGroupStreaks();
      expect(fake().argsOf("rpc:my_group_streaks", "rpc")).toEqual([
        { latest: new Date(times.previous).toISOString(), step: "2 minutes" },
      ]);
      expect(streaks).toEqual(new Map([[SUNDAY_CLUB, 6]]));
    } finally {
      times.testEveryMinutes = null;
    }
  });

  it("gives each group's streak by its id, 0s included", async () => {
    fake().answer("rpc:my_group_streaks", {
      data: [
        { group_id: SUNDAY_CLUB, streak: 4 },
        { group_id: BAND, streak: 12 },
        { group_id: NEW_GROUP, streak: 0 },
      ],
    });
    const streaks = await getMyGroupStreaks();
    expect(streaks).toBeInstanceOf(Map);
    expect(streaks).toEqual(new Map([[SUNDAY_CLUB, 4], [BAND, 12], [NEW_GROUP, 0]]));
  });

  it("asks only once however many groups you're in", async () => {
    fake().answer("rpc:my_group_streaks", {
      data: [
        { group_id: SUNDAY_CLUB, streak: 2 },
        { group_id: BAND, streak: 3 },
      ],
    });
    const streaks = await getMyGroupStreaks();
    expect(streaks.get(BAND)).toBe(3);
    expect(fake().callsFor("rpc:my_group_streaks")).toHaveLength(1);
    expect(fake().wasCalled("rpc:group_streak")).toBe(false);
  });

  it("gives no streaks rather than breaking the page when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:my_group_streaks", { error: { code: "XX000", message: "boom" } });
    const streaks = await getMyGroupStreaks();
    expect(fake().wasCalled("rpc:my_group_streaks")).toBe(true);
    expect(streaks).toEqual(new Map());
  });
});
