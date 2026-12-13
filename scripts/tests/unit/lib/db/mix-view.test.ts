// The data layer for viewing the Midweek Mix's answers: listing a prompt's
// answers and their comments (with the author's name and photo), which of
// them you've viewed, adding a comment and recording a view.
import { describe, expect, it } from "vitest";
import * as data from "@/lib/db";
import { addMixComment, listMixAnswers, listMixComments, listMixViewedIds, recordMixView } from "@/lib/db/mix";
import { DB_ERROR, expectDbError, filtersOn, insertedInto, newDb, orderingOn } from "./helpers";

const PROMPT_ID = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const USER = "3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
const A1 = "a1000000-0000-4000-8000-000000000001";
const A2 = "a2000000-0000-4000-8000-000000000002";

const ANSWERS = "table:mix_answers";
const COMMENTS = "table:mix_comments";
const VIEWS = "table:mix_views";

// The columns a query selected.
const selected = (fake: ReturnType<typeof newDb>["fake"], key: string) =>
  String(fake.argsOf(key, "select")?.[0] ?? "");

describe("listMixAnswers", () => {
  it("lists a prompt's answers, oldest first, with each author's name and photo", async () => {
    const { fake, db } = newDb();
    const rows = [
      { id: A1, prompt_id: PROMPT_ID, author: { display_name: "Sam", avatar_url: "s/face.jpg" } },
      { id: A2, prompt_id: PROMPT_ID, author: null },
    ];
    fake.answer(ANSWERS, { data: rows });

    expect(await listMixAnswers(db, PROMPT_ID)).toEqual(rows);
    expect(filtersOn(fake, ANSWERS)).toEqual({ prompt_id: PROMPT_ID });
    expect(orderingOn(fake, ANSWERS)).toEqual([["created_at", expect.objectContaining({ ascending: true })]]);
    expect(selected(fake, ANSWERS)).toContain("display_name");
    expect(selected(fake, ANSWERS)).toContain("avatar_url");
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer(ANSWERS, { error: DB_ERROR });
    await expectDbError(listMixAnswers(db, PROMPT_ID));
  });

  it("is also exported from the data layer's index", async () => {
    const { fake, db } = newDb();
    fake.answer(ANSWERS, { data: [{ id: A1 }] });
    expect(await data.listMixAnswers(db, PROMPT_ID)).toEqual([{ id: A1 }]);
    expect(typeof data.listMixViewedIds).toBe("function");
    expect(typeof data.listMixComments).toBe("function");
    expect(typeof data.addMixComment).toBe("function");
    expect(typeof data.recordMixView).toBe("function");
  });
});

describe("listMixViewedIds", () => {
  it("gives the answer IDs you've viewed among those asked about", async () => {
    const { fake, db } = newDb();
    fake.answer(VIEWS, { data: [{ answer_id: A2 }] });

    expect(await listMixViewedIds(db, [A1, A2])).toEqual([A2]);
    const inFilter = fake.callsFor(VIEWS).find((call) => call.method === "in");
    expect(inFilter?.args).toEqual(["answer_id", [A1, A2]]);
  });

  it("makes no query for an empty list", async () => {
    const { fake, db } = newDb();
    fake.answer(VIEWS, { data: [{ answer_id: A1 }] });

    expect(await listMixViewedIds(db, [])).toEqual([]);
    expect(fake.wasCalled(VIEWS)).toBe(false);
    // (and it does ask when there's something to ask about)
    expect(await listMixViewedIds(db, [A1])).toEqual([A1]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer(VIEWS, { error: DB_ERROR });
    await expectDbError(listMixViewedIds(db, [A1]));
  });
});

describe("listMixComments", () => {
  it("lists the comments on those answers, oldest first, with each author's name and photo", async () => {
    const { fake, db } = newDb();
    const rows = [{ id: "c1", answer_id: A1, author: { display_name: "Sam", avatar_url: null } }];
    fake.answer(COMMENTS, { data: rows });

    expect(await listMixComments(db, [A1, A2])).toEqual(rows);
    expect(fake.callsFor(COMMENTS).find((call) => call.method === "in")?.args).toEqual(["answer_id", [A1, A2]]);
    expect(orderingOn(fake, COMMENTS)).toEqual([["created_at", expect.objectContaining({ ascending: true })]]);
    expect(selected(fake, COMMENTS)).toContain("display_name");
    expect(selected(fake, COMMENTS)).toContain("avatar_url");
  });

  it("makes no query for an empty list", async () => {
    const { fake, db } = newDb();
    fake.answer(COMMENTS, { data: [{ id: "c1" }] });

    expect(await listMixComments(db, [])).toEqual([]);
    expect(fake.wasCalled(COMMENTS)).toBe(false);
    expect(await listMixComments(db, [A1])).toEqual([{ id: "c1" }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer(COMMENTS, { error: DB_ERROR });
    await expectDbError(listMixComments(db, [A1]));
  });
});

describe("addMixComment", () => {
  it("inserts one comment with its answer, author and text", async () => {
    const { fake, db } = newDb();
    await addMixComment(db, { answerId: A1, userId: USER, body: "Great pick" });
    expect(insertedInto(fake, COMMENTS)).toEqual([{ answer_id: A1, user_id: USER, body: "Great pick" }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = newDb();
    fake.answer(COMMENTS, { error: DB_ERROR });
    await expectDbError(addMixComment(db, { answerId: A1, userId: USER, body: "Great pick" }));
    expect(insertedInto(fake, COMMENTS)).toHaveLength(1);
  });
});

describe("recordMixView", () => {
  it("inserts one view for you and that answer", async () => {
    const { fake, db } = newDb();
    await recordMixView(db, A1, USER);
    expect(insertedInto(fake, VIEWS)).toEqual([{ answer_id: A1, user_id: USER }]);
  });

  it("doesn't treat \"already there\" (23505) as an error", async () => {
    const { fake, db } = newDb();
    fake.answer(VIEWS, { error: { code: "23505", message: "duplicate key value" } });
    await expect(recordMixView(db, A1, USER)).resolves.toBeUndefined();
    expect(insertedInto(fake, VIEWS)).toHaveLength(1);
  });

  it("throws a DbError for any other error", async () => {
    const { fake, db } = newDb();
    fake.answer(VIEWS, { error: DB_ERROR });
    await expectDbError(recordMixView(db, A1, USER));
    expect(insertedInto(fake, VIEWS)).toHaveLength(1);
  });
});
