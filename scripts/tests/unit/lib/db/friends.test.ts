// The data layer for friends: the ids of a person's friends.
import { describe, expect, it } from "vitest";
import { listFriendIds } from "@/lib/db/friends";
import { expectDbError, DB_ERROR, filtersOn, newDb } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const FRIEND_A = "aaaaaaaa-0000-4000-8000-000000000001";
const FRIEND_B = "bbbbbbbb-0000-4000-8000-000000000002";

describe("listFriendIds", () => {
  it("gives the friend_id of each of that person's friendships", async () => {
    const { fake, db } = newDb();
    fake.answer("table:friendships", {
      data: [
        { user_id: USER, friend_id: FRIEND_A, created_at: "2026-11-26T00:00:00.000Z" },
        { user_id: USER, friend_id: FRIEND_B, created_at: "2026-11-27T00:00:00.000Z" },
      ],
    });

    expect(await listFriendIds(db, USER)).toEqual([FRIEND_A, FRIEND_B]);
    expect(filtersOn(fake, "table:friendships")).toEqual({ user_id: USER });
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:friendships", { data: null });

    expect(await listFriendIds(db, USER)).toEqual([]);
    expect(filtersOn(fake, "table:friendships")).toEqual({ user_id: USER });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:friendships", { error: DB_ERROR });

    await expectDbError(listFriendIds(db, USER));
  });
});
