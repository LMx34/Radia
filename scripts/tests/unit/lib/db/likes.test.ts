// The data layer for likes: liking a pick, unliking it and listing its likes.
import { describe, expect, it } from "vitest";
import { likePick, listLikes, unlikePick } from "@/lib/db/likes";
import { expectDbError, DB_ERROR, filtersOn, insertedInto, methodsOn, newDb } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const PICK_ID = "7a1c2d3e-4f50-4617-8899-aabbccddeeff";

describe("likePick", () => {
  it("inserts a like from that person on that pick", async () => {
    const { fake, db } = newDb();

    await likePick(db, PICK_ID, USER);

    expect(insertedInto(fake, "table:likes")).toEqual([{ pick_id: PICK_ID, user_id: USER }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:likes", { error: { code: "23505", message: "duplicate key value" } });

    await expectDbError(likePick(db, PICK_ID, USER), { code: "23505", message: "duplicate key value" });
  });
});

describe("unlikePick", () => {
  it("deletes that person's like on that pick only", async () => {
    const { fake, db } = newDb();

    await unlikePick(db, PICK_ID, USER);

    expect(methodsOn(fake, "table:likes")).toContain("delete");
    expect(filtersOn(fake, "table:likes")).toEqual({ pick_id: PICK_ID, user_id: USER });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:likes", { error: DB_ERROR });

    await expectDbError(unlikePick(db, PICK_ID, USER));
  });
});

describe("listLikes", () => {
  it("lists the likes on a pick", async () => {
    const { fake, db } = newDb();
    const likes = [{ pick_id: PICK_ID, user_id: USER, created_at: "2026-12-06T04:00:00.000Z" }];
    fake.answer("table:likes", { data: likes });

    expect(await listLikes(db, PICK_ID)).toEqual(likes);
    expect(filtersOn(fake, "table:likes")).toEqual({ pick_id: PICK_ID });
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:likes", { data: null });

    expect(await listLikes(db, PICK_ID)).toEqual([]);
    expect(filtersOn(fake, "table:likes")).toEqual({ pick_id: PICK_ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:likes", { error: DB_ERROR });

    await expectDbError(listLikes(db, PICK_ID));
  });
});
