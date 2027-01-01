// The Users table's retention columns, up to the point they're drawn:
// loadAdminUsers() asks admin_users() about the latest reveal that has happened
// and turns its counts into Pick rate, Last 4 reveals, Streak, First reveal and
// Reveals opened; sortUsers() sorts by each; filterUsers() has "slipping"; and
// the page shows them, or its usual message when the users can't be loaded.
// (How they're drawn and clicked is in users-retention-view.test.ts.)
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminUsersPage from "@/app/admin/users/page";
import { loadAdminUsers } from "@/features/admin/data";
import { filterUsers, sortUsers, type AdminUserRow, type UserFilters, type UserSortColumn } from "@/features/admin/users-table";
import { fake } from "../support/fake-supabase";
import { textOf } from "./markup";

type Counts = Partial<{
  created_at: string;
  sign_up_method: string;
  visits_7d: number;
  eligible_reveals: number;
  eligible_picked: number;
  recent_reveals: number;
  recent_picked: number;
  streak: number;
  first_reveal_picked: boolean | null;
  tracked_picks: number;
  tracked_opened: number;
  reveals_since_pick: number | null;
}>;

// A row as admin_users(p_latest) gives it, for someone with no eligible reveal
// yet unless the counts say otherwise.
const databaseRow = (name: string, counts: Counts = {}) => ({
  user_id: `${name}-id`,
  display_name: name,
  sign_up_method: "email",
  created_at: "2026-12-01T00:00:00.000Z",
  last_seen_at: null,
  activity_score: 0,
  visits_7d: 0,
  visits_30d: 0,
  friends: 0,
  groups: 0,
  picks: counts.eligible_picked ?? 0,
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
  ...counts,
});

async function load(...rows: ReturnType<typeof databaseRow>[]): Promise<AdminUserRow[]> {
  fake().answer("rpc:admin_users", { data: rows });
  return loadAdminUsers();
}

const retentionOf = (row: AdminUserRow | undefined) => ({
  pickRate: row?.pickRate,
  lastFour: row?.lastFour,
  streak: row?.streak,
  firstReveal: row?.firstReveal,
  revealOpenRate: row?.revealOpenRate,
  revealsSincePick: row?.revealsSincePick,
});

const names = (rows: AdminUserRow[]) => rows.map((row) => row.name);

describe("which reveal loadAdminUsers asks about", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The p_latest it sends at a moment.
  async function latestAskedAt(now: string) {
    vi.setSystemTime(new Date(now));
    await load();
    const args = fake().callsFor("rpc:admin_users").at(-1)?.args[0] as { p_latest?: unknown } | undefined;
    return args?.p_latest;
  }

  it("asks for the figures up to the latest reveal that has happened, never the upcoming one", async () => {
    // Thursday 24 December 2026: the last reveal was Sunday 20 December, 1pm in Brisbane.
    expect(await latestAskedAt("2026-12-24T05:00:00.000Z")).toBe("2026-12-20T03:00:00.000Z");
  });

  it("moves on to a new reveal at the moment it happens, not a second before", async () => {
    expect(await latestAskedAt("2026-12-27T02:59:59.000Z")).toBe("2026-12-20T03:00:00.000Z");
    expect(await latestAskedAt("2026-12-27T03:00:00.000Z")).toBe("2026-12-27T03:00:00.000Z");
  });
});

describe("loadAdminUsers' retention figures", () => {
  it("turns the counts into unrounded shares, the last 4, the streak and the first reveal", async () => {
    const [ana] = await load(
      databaseRow("Ana", {
        eligible_reveals: 16,
        eligible_picked: 10,
        recent_reveals: 4,
        recent_picked: 3,
        streak: 2,
        first_reveal_picked: true,
        tracked_picks: 8,
        tracked_opened: 1,
        reveals_since_pick: 0,
      }),
    );
    expect(retentionOf(ana)).toEqual({
      pickRate: 62.5,
      lastFour: { picked: 3, reveals: 4 },
      streak: 2,
      firstReveal: "picked",
      revealOpenRate: 12.5,
      revealsSincePick: 0,
    });
  });

  it("gives someone eligible who has never picked 0 for their pick rate and streak, and nothing for reveals opened", async () => {
    const [bo] = await load(
      databaseRow("Bo", { eligible_reveals: 1, recent_reveals: 1, first_reveal_picked: false }),
    );
    expect(retentionOf(bo)).toEqual({
      pickRate: 0,
      lastFour: { picked: 0, reveals: 1 },
      streak: 0,
      firstReveal: "missed",
      revealOpenRate: null,
      revealsSincePick: null,
    });
  });

  it("gives 0, not nothing, to someone with tracked picks who opened none of their reveals", async () => {
    const [cy] = await load(
      databaseRow("Cy", {
        eligible_reveals: 2,
        eligible_picked: 2,
        recent_reveals: 2,
        recent_picked: 2,
        streak: 2,
        first_reveal_picked: true,
        tracked_picks: 1,
        reveals_since_pick: 0,
      }),
    );
    expect(retentionOf(cy)).toEqual({
      pickRate: 100,
      lastFour: { picked: 2, reveals: 2 },
      streak: 2,
      firstReveal: "picked",
      revealOpenRate: 0,
      revealsSincePick: 0,
    });
  });

  it("gives nothing at all to someone with no eligible reveal yet, whose streak isn't 0 but unmeasured", async () => {
    const [dee, eva] = await load(
      databaseRow("Dee"),
      databaseRow("Eva", { eligible_reveals: 1, recent_reveals: 1, first_reveal_picked: false }),
    );
    expect([retentionOf(dee), eva?.streak]).toEqual([
      { pickRate: null, lastFour: null, streak: null, firstReveal: null, revealOpenRate: null, revealsSincePick: null },
      0,
    ]);
  });
});

describe("sorting by the retention columns", () => {
  const both = (rows: AdminUserRow[], column: UserSortColumn) => ({
    desc: names(sortUsers(rows, column, "desc")),
    asc: names(sortUsers(rows, column, "asc")),
  });

  it("sorts Last 4 reveals by its share: 1/1 ties with 4/4 and beats 3/4, and ties go to the newest account", () => {
    const row = (name: string, day: string, lastFour: AdminUserRow["lastFour"]): AdminUserRow => ({
      id: `${name}-id`,
      name,
      signUpMethod: "email",
      createdAt: `2026-12-${day}T00:00:00.000Z`,
      lastSeenAt: null,
      activityScore: 0,
      visits7d: 0,
      visits30d: 0,
      friends: 0,
      groups: 0,
      picks: 0,
      likes: 0,
      comments: 0,
      goldenGiven: 0,
      goldenReceived: 0,
      playbacks: 0,
      spotifyOpens: 0,
      mixAnswers: 0,
      mixListens: 0,
      pickRate: null,
      lastFour,
      streak: null,
      firstReveal: null,
      revealOpenRate: null,
      revealsSincePick: null,
    });
    const rows = [
      row("None yet", "20", null),
      row("0/1", "19", { picked: 0, reveals: 1 }),
      row("3/4", "18", { picked: 3, reveals: 4 }),
      row("1/2", "17", { picked: 1, reveals: 2 }),
      row("2/4", "16", { picked: 2, reveals: 4 }),
      row("4/4", "09", { picked: 4, reveals: 4 }),
      row("1/1", "10", { picked: 1, reveals: 1 }),
      row("0/4", "02", { picked: 0, reveals: 4 }),
    ];
    expect(both(rows, "lastFour")).toEqual({
      desc: ["1/1", "4/4", "3/4", "1/2", "2/4", "0/1", "0/4", "None yet"],
      asc: ["0/1", "0/4", "1/2", "2/4", "3/4", "1/1", "4/4", "None yet"],
    });
  });

  it("sorts Pick rate by the exact share, not the rounded one, with nothing to measure last both ways", async () => {
    // 2/3 and 667/1000 both show 67%, and the older account has the higher share.
    const rows = await load(
      databaseRow("Not yet", { created_at: "2026-12-20T00:00:00.000Z" }),
      databaseRow("Two thirds", { eligible_reveals: 3, eligible_picked: 2, created_at: "2026-12-10T00:00:00.000Z" }),
      databaseRow("Just over", { eligible_reveals: 1000, eligible_picked: 667, created_at: "2026-12-05T00:00:00.000Z" }),
      databaseRow("Never", { eligible_reveals: 4, created_at: "2026-12-12T00:00:00.000Z" }),
    );
    expect(both(rows, "pickRate")).toEqual({
      desc: ["Just over", "Two thirds", "Never", "Not yet"],
      asc: ["Never", "Two thirds", "Just over", "Not yet"],
    });
  });

  it("sorts Reveals opened by the exact share, with nobody tracked last both ways", async () => {
    const picked = { eligible_reveals: 4, eligible_picked: 4 };
    const rows = await load(
      databaseRow("Untracked", { ...picked, created_at: "2026-12-20T00:00:00.000Z" }),
      databaseRow("Two thirds", { ...picked, tracked_picks: 3, tracked_opened: 2, created_at: "2026-12-10T00:00:00.000Z" }),
      databaseRow("Just over", { ...picked, tracked_picks: 1000, tracked_opened: 667, created_at: "2026-12-05T00:00:00.000Z" }),
      databaseRow("None opened", { ...picked, tracked_picks: 2, created_at: "2026-12-12T00:00:00.000Z" }),
    );
    expect(both(rows, "revealOpenRate")).toEqual({
      desc: ["Just over", "Two thirds", "None opened", "Untracked"],
      asc: ["None opened", "Two thirds", "Just over", "Untracked"],
    });
  });

  it("sorts Streak by number, with nobody eligible last both ways", async () => {
    const rows = await load(
      databaseRow("Not yet", { created_at: "2026-12-20T00:00:00.000Z" }),
      databaseRow("Two", { eligible_reveals: 12, streak: 2, created_at: "2026-12-10T00:00:00.000Z" }),
      databaseRow("Ten", { eligible_reveals: 12, streak: 10, created_at: "2026-12-05T00:00:00.000Z" }),
      databaseRow("Zero", { eligible_reveals: 12, streak: 0, created_at: "2026-12-12T00:00:00.000Z" }),
    );
    expect(both(rows, "streak")).toEqual({
      desc: ["Ten", "Two", "Zero", "Not yet"],
      asc: ["Zero", "Two", "Ten", "Not yet"],
    });
  });

  it("sorts First reveal with Picked before Missed when descending, and nobody eligible last both ways", async () => {
    const rows = await load(
      databaseRow("Not yet", { created_at: "2026-12-20T00:00:00.000Z" }),
      databaseRow("Missed", { eligible_reveals: 2, first_reveal_picked: false, created_at: "2026-12-12T00:00:00.000Z" }),
      databaseRow("Picked", { eligible_reveals: 2, first_reveal_picked: true, created_at: "2026-12-05T00:00:00.000Z" }),
      databaseRow("Picked, newer", { eligible_reveals: 2, first_reveal_picked: true, created_at: "2026-12-06T00:00:00.000Z" }),
    );
    expect(both(rows, "firstReveal")).toEqual({
      desc: ["Picked, newer", "Picked", "Missed", "Not yet"],
      asc: ["Missed", "Picked, newer", "Picked", "Not yet"],
    });
  });
});

describe("the Slipping filter", () => {
  const SLIPPING: UserFilters = { query: "", signUpMethod: "all", activity: "any", picks: "slipping" };
  const eligible = { eligible_reveals: 9, first_reveal_picked: false };
  const everyone = () =>
    load(
      databaseRow("Picked the latest", { ...eligible, eligible_picked: 3, streak: 1, reveals_since_pick: 0 }),
      databaseRow("Missed one", { ...eligible, eligible_picked: 3, reveals_since_pick: 1 }),
      databaseRow("Missed two", { ...eligible, eligible_picked: 3, reveals_since_pick: 2, visits_7d: 4 }),
      databaseRow("Long gone", { ...eligible, eligible_picked: 1, reveals_since_pick: 8, sign_up_method: "google" }),
      databaseRow("Never picked", eligible),
      databaseRow("Too new"),
    );

  it("shows people who have picked before and missed both of the last two reveals, not one, and never those who have never picked", async () => {
    expect(names(filterUsers(await everyone(), SLIPPING))).toEqual(["Missed two", "Long gone"]);
  });

  it("works together with the other filters", async () => {
    const rows = await everyone();
    const shown = (changes: Partial<UserFilters>) => names(filterUsers(rows, { ...SLIPPING, ...changes }));
    expect({
      name: shown({ query: "gone" }),
      method: shown({ signUpMethod: "google" }),
      activity: shown({ activity: "active-7d" }),
      nobody: shown({ signUpMethod: "google", activity: "active-7d" }),
    }).toEqual({ name: ["Long gone"], method: ["Long gone"], activity: ["Missed two"], nobody: [] });
  });
});

describe("the Users page", () => {
  async function open(): Promise<string> {
    const stream = await renderToReadableStream(createElement(AdminUsersPage));
    await stream.allReady;
    return textOf(await new Response(stream).text());
  }

  it("shows the retention columns, or its usual message when the users can't be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:is_admin", { data: true });
    fake().answer("rpc:admin_users", { data: [databaseRow("Ana", { eligible_reveals: 8, eligible_picked: 7 })] });
    const loaded = await open();
    fake().answer("rpc:admin_users", { error: { code: "22023", message: "Not yet" } });
    const failed = await open();
    expect(failed).toContain("Couldn’t load the users. Please try again.");
    expect(failed).not.toContain("Pick rate");
    expect(loaded).toContain("Pick rate");
    expect(loaded).toContain("88%");
  });
});
