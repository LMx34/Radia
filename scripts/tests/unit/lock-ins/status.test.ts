// Who's locked in (src/features/lock-ins/status.ts), streaks
// (src/features/streaks/streaks.ts) and Home's line about friends
// (src/features/lock-ins/wording.ts). The database decides who may know
// what; these check what's asked for and how the answers are counted.
import { describe, expect, it, vi } from "vitest";
import { getFriendLockIns, getGroupLockIns } from "@/features/lock-ins/status";
import { lockInLine } from "@/features/lock-ins/wording";
import { getStreaks } from "@/features/streaks/streaks";
import { fake } from "../support/fake-supabase";

const times = vi.hoisted(() => ({
  previous: Date.parse("2026-11-29T03:00:00Z"),
  next: Date.parse("2026-12-06T03:00:00Z"),
  testEveryMinutes: null as number | null,
}));
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: times.next - 1000, ...times }),
}));

const GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("a group's lock-ins", () => {
  it("asks about the upcoming reveal, for that group only", async () => {
    await getGroupLockIns(GROUP);
    expect(fake().argsOf("rpc:group_lock_ins", "rpc")).toEqual([
      { reveal: new Date(times.next).toISOString(), only_group: GROUP },
    ]);
  });

  it("counts members, and who's picked", async () => {
    fake().answer("rpc:group_lock_ins", {
      data: [
        { group_id: GROUP, user_id: "a", locked_in: true },
        { group_id: GROUP, user_id: "b", locked_in: false },
        { group_id: GROUP, user_id: "c", locked_in: true },
      ],
    });
    const lockIns = await getGroupLockIns(GROUP);
    expect(lockIns?.total).toBe(3);
    expect([...(lockIns?.lockedIn ?? [])].sort()).toEqual(["a", "c"]);
  });

  it("never counts another group's members", async () => {
    fake().answer("rpc:group_lock_ins", {
      data: [
        { group_id: GROUP, user_id: "a", locked_in: false },
        { group_id: OTHER_GROUP, user_id: "z", locked_in: true },
      ],
    });
    const lockIns = await getGroupLockIns(GROUP);
    expect(lockIns?.total).toBe(1);
    expect(lockIns?.lockedIn.size).toBe(0);
  });

  it("is left out (null) when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:group_lock_ins", { error: { code: "XX000", message: "boom" } });
    expect(await getGroupLockIns(GROUP)).toBeNull();
  });
});

describe("friends' lock-ins", () => {
  it("asks about the upcoming reveal, never the latest one", async () => {
    await getFriendLockIns();
    expect(fake().argsOf("rpc:friend_lock_ins", "rpc")).toEqual([{ reveal: new Date(times.next).toISOString() }]);
  });

  it("counts friends, and who's picked", async () => {
    fake().answer("rpc:friend_lock_ins", {
      data: [
        { user_id: "a", locked_in: true },
        { user_id: "b", locked_in: false },
      ],
    });
    const lockIns = await getFriendLockIns();
    expect(lockIns).toEqual({ total: 2, lockedIn: new Set(["a"]) });
  });

  it("is nobody when you have no friends", async () => {
    fake().answer("rpc:friend_lock_ins", { data: [] });
    expect(await getFriendLockIns()).toEqual({ total: 0, lockedIn: new Set() });
  });

  it("is left out (null) when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:friend_lock_ins", { error: { code: "XX000", message: "boom" } });
    expect(await getFriendLockIns()).toBeNull();
  });
});

describe("Home's line about friends locking in", () => {
  it("shows nothing for someone with no friends", () => {
    expect(lockInLine(0, 0, false)).toBeNull();
    expect(lockInLine(0, 0, true)).toBeNull();
  });

  it("nudges you to be first, opening the picker, when nobody has picked", () => {
    expect(lockInLine(0, 4, false)).toEqual({ kind: "be-first", count: 0, href: "/pick" });
  });

  it("says you're first on air when only you have", () => {
    expect(lockInLine(0, 4, true)).toEqual({ kind: "first-on-air", count: 0, href: "/people" });
  });

  it("gives the number otherwise, opening People", () => {
    expect(lockInLine(1, 4, false)).toEqual({ kind: "some", count: 1, href: "/people" });
    expect(lockInLine(3, 4, true)).toEqual({ kind: "some", count: 3, href: "/people" });
  });

  it("says 'All N' only when every one of 2 or more friends has", () => {
    expect(lockInLine(4, 4, false)).toEqual({ kind: "all", count: 4, href: "/people" });
    expect(lockInLine(1, 1, false)).toEqual({ kind: "some", count: 1, href: "/people" });
  });
});

describe("streaks", () => {
  it("asks nothing when there's nobody to ask about", async () => {
    expect(await getStreaks([])).toEqual(new Map());
    expect(fake().wasCalled("rpc:pick_streaks")).toBe(false);
  });

  it("counts back from the latest reveal, a week at a time", async () => {
    fake().answer("rpc:pick_streaks", { data: [{ user_id: "a", streak: 3 }, { user_id: "b", streak: 0 }] });
    const streaks = await getStreaks(["a", "b"]);
    expect(fake().argsOf("rpc:pick_streaks", "rpc")).toEqual([
      { people: ["a", "b"], latest: new Date(times.previous).toISOString(), step: "7 days" },
    ]);
    expect(streaks).toEqual(new Map([["a", 3], ["b", 0]]));
  });

  it("steps by the test mode's minutes on the dev server", async () => {
    times.testEveryMinutes = 2;
    try {
      await getStreaks(["a"]);
      expect(fake().argsOf("rpc:pick_streaks", "rpc")).toEqual([
        expect.objectContaining({ step: "2 minutes" }),
      ]);
    } finally {
      times.testEveryMinutes = null;
    }
  });

  it("shows no streaks (rather than breaking the page) when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:pick_streaks", { error: { code: "XX000", message: "boom" } });
    expect(await getStreaks(["a"])).toEqual(new Map());
  });
});
