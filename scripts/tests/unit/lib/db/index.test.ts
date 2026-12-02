// The data layer as a whole: src/lib/db/index.ts offers every function, and
// they all use the client they're given (so the logged-in client keeps its
// row-level security) and never read personal codes.
import { describe, expect, it } from "vitest";
import * as db from "@/lib/db";
import { DbError } from "@/lib/db/errors";
import * as comments from "@/lib/db/comments";
import * as friends from "@/lib/db/friends";
import * as groups from "@/lib/db/groups";
import * as likes from "@/lib/db/likes";
import * as picks from "@/lib/db/picks";
import * as profiles from "@/lib/db/profiles";
import * as rpc from "@/lib/db/rpc";
import { fake as sharedFake } from "../../support/fake-supabase";
import { newDb } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const PICK_ID = "7a1c2d3e-4f50-4617-8899-aabbccddeeff";
const GROUP_ID = "aaaaaaaa-1111-4000-8000-000000000001";
const REVEAL_ISO = "2026-12-06T03:00:00.000Z";

async function callEverything(given: ReturnType<typeof newDb>["db"]) {
  await db.getProfile(given, USER);
  await db.updateProfile(given, USER, { display_name: "Sam" });
  await db.getPick(given, PICK_ID);
  await db.getPickFor(given, USER, REVEAL_ISO);
  await db.listPicksForReveal(given, REVEAL_ISO);
  await db.listPicksByUser(given, USER);
  await db.listComments(given, PICK_ID);
  await db.addComment(given, { pickId: PICK_ID, userId: USER, body: "Nice" });
  await db.deleteComment(given, PICK_ID);
  await db.likePick(given, PICK_ID, USER);
  await db.unlikePick(given, PICK_ID, USER);
  await db.listLikes(given, PICK_ID);
  await db.listFriendIds(given, USER);
  await db.getGroup(given, GROUP_ID);
  await db.listGroupsOf(given, USER);
  await db.listGroupMemberIds(given, GROUP_ID);
  await db.callRpc(given, "friend_lock_ins", { reveal: REVEAL_ISO });
}

describe("the data layer", () => {
  it("re-exports every function and DbError from one place", async () => {
    expect(db.DbError).toBe(DbError);
    expect(db.getProfile).toBe(profiles.getProfile);
    expect(db.updateProfile).toBe(profiles.updateProfile);
    expect(db.getPick).toBe(picks.getPick);
    expect(db.getPickFor).toBe(picks.getPickFor);
    expect(db.listPicksForReveal).toBe(picks.listPicksForReveal);
    expect(db.listPicksByUser).toBe(picks.listPicksByUser);
    expect(db.listComments).toBe(comments.listComments);
    expect(db.addComment).toBe(comments.addComment);
    expect(db.deleteComment).toBe(comments.deleteComment);
    expect(db.likePick).toBe(likes.likePick);
    expect(db.unlikePick).toBe(likes.unlikePick);
    expect(db.listLikes).toBe(likes.listLikes);
    expect(db.listFriendIds).toBe(friends.listFriendIds);
    expect(db.getGroup).toBe(groups.getGroup);
    expect(db.listGroupsOf).toBe(groups.listGroupsOf);
    expect(db.listGroupMemberIds).toBe(groups.listGroupMemberIds);
    expect(db.callRpc).toBe(rpc.callRpc);

    // And they do something through it.
    const { fake, db: given } = newDb();
    await db.getProfile(given, USER);
    expect(fake.wasCalled("table:profiles")).toBe(true);
  });

  it("queries only the client it is given, never one of its own", async () => {
    const { fake, db: given } = newDb();

    await callEverything(given);

    for (const key of [
      "table:profiles",
      "table:picks",
      "table:comments",
      "table:likes",
      "table:friendships",
      "table:groups",
      "table:group_members",
      "rpc:friend_lock_ins",
    ]) {
      expect(fake.wasCalled(key), key).toBe(true);
    }
    expect(sharedFake().calls).toEqual([]);
  });

  it("never reads personal codes", async () => {
    const { fake, db: given } = newDb();

    await callEverything(given);

    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.wasCalled("table:personal_codes")).toBe(false);
  });
});
