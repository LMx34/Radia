// The data layer for comments: listing a pick's comments, adding one and
// deleting one.
import { describe, expect, it } from "vitest";
import { addComment, deleteComment, listComments } from "@/lib/db/comments";
import { expectDbError, DB_ERROR, filtersOn, insertedInto, methodsOn, newDb, orderingOn } from "./helpers";

const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const PICK_ID = "7a1c2d3e-4f50-4617-8899-aabbccddeeff";
const COMMENT_ID = "0b1c2d3e-4f50-4617-8899-001122334455";

function comment(id: string, created_at: string) {
  return { id, pick_id: PICK_ID, user_id: USER, body: "Great song", created_at };
}

describe("listComments", () => {
  it("lists a pick's comments, oldest first", async () => {
    const { fake, db } = newDb();
    const comments = [comment("a", "2026-12-06T04:00:00.000Z"), comment("b", "2026-12-06T05:00:00.000Z")];
    fake.answer("table:comments", { data: comments });

    expect(await listComments(db, PICK_ID)).toEqual(comments);
    expect(filtersOn(fake, "table:comments")).toEqual({ pick_id: PICK_ID });
    expect(orderingOn(fake, "table:comments")).toEqual([["created_at", expect.objectContaining({ ascending: true })]]);
  });

  it("returns an empty list when the database gives no data", async () => {
    const { fake, db } = newDb();
    fake.answer("table:comments", { data: null });

    expect(await listComments(db, PICK_ID)).toEqual([]);
    expect(filtersOn(fake, "table:comments")).toEqual({ pick_id: PICK_ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:comments", { error: DB_ERROR });

    await expectDbError(listComments(db, PICK_ID));
  });
});

describe("addComment", () => {
  it("inserts one comment with its pick, author and text", async () => {
    const { fake, db } = newDb();

    await addComment(db, { pickId: PICK_ID, userId: USER, body: "Great song" });

    expect(insertedInto(fake, "table:comments")).toEqual([{ pick_id: PICK_ID, user_id: USER, body: "Great song" }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:comments", { error: DB_ERROR });

    await expectDbError(addComment(db, { pickId: PICK_ID, userId: USER, body: "Great song" }));
  });
});

describe("deleteComment", () => {
  it("deletes one comment by id", async () => {
    const { fake, db } = newDb();

    await deleteComment(db, COMMENT_ID);

    expect(methodsOn(fake, "table:comments")).toContain("delete");
    expect(filtersOn(fake, "table:comments")).toEqual({ id: COMMENT_ID });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer("table:comments", { error: DB_ERROR });

    await expectDbError(deleteComment(db, COMMENT_ID));
  });
});
