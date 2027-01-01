// Loading the Users page's table (src/features/admin/data.ts). loadAdminUsers()
// calls the database's admin_users() with the logged-in person's own client
// (never the secret key, so the database's own admin check applies) and turns
// each row into an AdminUserRow.
import { describe, expect, it, vi } from "vitest";
import { loadAdminUsers } from "@/features/admin/data";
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

const DATABASE_ROWS = [
  {
    user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    display_name: "Zoë Hart",
    sign_up_method: "email",
    created_at: "2026-11-26T03:00:00.000Z",
    last_seen_at: "2026-12-06T01:15:00.000Z",
    activity_score: 42.5,
    visits_7d: 5,
    visits_30d: 14,
    friends: 3,
    groups: 2,
    picks: 2,
    likes: 7,
    comments: 1,
    golden_given: 5,
    golden_received: 12,
    playbacks: 9,
    spotify_opens: 4,
    mix_answers: 3,
    mix_listens: 6,
    eligible_reveals: 8,
    eligible_picked: 7,
    recent_reveals: 4,
    recent_picked: 3,
    streak: 2,
    first_reveal_picked: true,
    tracked_picks: 4,
    tracked_opened: 1,
    reveals_since_pick: 0,
  },
  {
    user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    display_name: "Ben",
    sign_up_method: "google",
    created_at: "2026-12-01T09:30:00.000Z",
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
  },
];

describe("loadAdminUsers", () => {
  it("calls admin_users() and turns each row into an AdminUserRow", async () => {
    fake().answer("rpc:admin_users", { data: DATABASE_ROWS });
    const rows = await loadAdminUsers();
    expect(fake().callsFor("rpc:admin_users")).toHaveLength(1);
    expect(rows).toEqual([
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        name: "Zoë Hart",
        signUpMethod: "email",
        createdAt: "2026-11-26T03:00:00.000Z",
        lastSeenAt: "2026-12-06T01:15:00.000Z",
        activityScore: 42.5,
        visits7d: 5,
        visits30d: 14,
        friends: 3,
        groups: 2,
        picks: 2,
        likes: 7,
        comments: 1,
        goldenGiven: 5,
        goldenReceived: 12,
        playbacks: 9,
        spotifyOpens: 4,
        mixAnswers: 3,
        mixListens: 6,
        pickRate: 87.5,
        lastFour: { picked: 3, reveals: 4 },
        streak: 2,
        firstReveal: "picked",
        revealOpenRate: 25,
        revealsSincePick: 0,
      },
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Ben",
        signUpMethod: "google",
        createdAt: "2026-12-01T09:30:00.000Z",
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
        lastFour: null,
        streak: null,
        firstReveal: null,
        revealOpenRate: null,
        revealsSincePick: null,
      },
    ]);
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    secretKey.used = 0;
    fake().answer("rpc:admin_users", { data: DATABASE_ROWS });
    await loadAdminUsers();
    expect(fake().wasCalled("rpc:admin_users")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("throws when admin_users() fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_users", { error: { code: "42501", message: "Admins only" } });
    const outcome = await loadAdminUsers().then(
      (rows) => ({ resolvedWith: rows }),
      (thrown: unknown) => thrown,
    );
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_users")).toBe(true);
  });
});
