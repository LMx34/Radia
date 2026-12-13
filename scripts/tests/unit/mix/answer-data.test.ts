// The data layer for answering the Midweek Mix (src/lib/db/mix.ts):
// getMyMixAnswer, one person's answer to one prompt (or null), and
// listMixAnswerers, the rows of the mix_answerers database function (your
// people who have answered: ID, name and photo only). Both read through the
// client they're given, so the database's rules apply, and throw a DbError on
// a database error.
import { describe, expect, it } from "vitest";
import * as data from "@/lib/db";
import { getMyMixAnswer, listMixAnswerers } from "@/lib/db/mix";
import { fake as sharedFake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { DB_ERROR, expectDbError, filtersOn, newDb } from "../lib/db/helpers";
import { answerer, answerLikeSupabase, answerRow, PROMPT } from "./answer-kit";

const ANSWERS = "table:mix_answers";
const ANSWERERS = "rpc:mix_answerers";

// A data-layer client of its own, answering like Supabase.
function answersDb() {
  const made = newDb();
  answerLikeSupabase(made.fake);
  return made;
}

// Whether the query asked for at most one row.
function asksForOneRow(fake: ReturnType<typeof newDb>["fake"]) {
  return fake
    .callsFor(ANSWERS)
    .some(
      (call) =>
        call.method === "maybeSingle" ||
        call.method === "single" ||
        (call.method === "limit" && call.args[0] === 1) ||
        (call.method === "range" && call.args[0] === 0 && call.args[1] === 0),
    );
}

describe("getMyMixAnswer", () => {
  it("reads that person's answer to that prompt from mix_answers, as one row, through the client it's given", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERS, { data: [answerRow()] });

    expect(await getMyMixAnswer(db, PROMPT.id, testUser.id)).toEqual(answerRow());
    expect(filtersOn(fake, ANSWERS)).toEqual({ prompt_id: PROMPT.id, user_id: testUser.id });
    expect(asksForOneRow(fake)).toBe(true);
    // Only mix_answers, and never through a client of its own.
    expect(fake.calls.map((call) => call.key).filter((key) => key !== ANSWERS)).toEqual([]);
    expect(sharedFake().calls).toEqual([]);
  });

  it("returns null when that person hasn't answered that prompt", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERS, { data: [] });

    expect(await getMyMixAnswer(db, PROMPT.id, testUser.id)).toBeNull();
    expect(filtersOn(fake, ANSWERS)).toEqual({ prompt_id: PROMPT.id, user_id: testUser.id });
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERS, { error: DB_ERROR });

    await expectDbError(getMyMixAnswer(db, PROMPT.id, testUser.id));
  });

  it("is offered from @/lib/db as well", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERS, { data: [answerRow()] });

    expect(data.getMyMixAnswer).toBe(getMyMixAnswer);
    expect(await data.getMyMixAnswer(db, PROMPT.id, testUser.id)).toEqual(answerRow());
  });
});

describe("listMixAnswerers", () => {
  // In the order the database function gives them (earliest answer first),
  // which isn't alphabetical here. Riley has no photo.
  const ROWS = [answerer(1, "Sam"), answerer(2, "Alex"), answerer(3, "Riley", false)];

  it("calls mix_answerers with the prompt's id, through the client it's given, and gives its rows in its order", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERERS, { data: ROWS });

    expect(await listMixAnswerers(db, PROMPT.id)).toEqual(ROWS);
    expect(fake.callsFor(ANSWERERS).filter((call) => call.method === "rpc").map((call) => call.args)).toEqual([
      [{ p_prompt_id: PROMPT.id }],
    ]);
    // Only the function: never anyone's answers directly, and never through a
    // client of its own.
    expect(fake.calls.map((call) => call.key).filter((key) => key !== ANSWERERS)).toEqual([]);
    expect(sharedFake().calls).toEqual([]);
  });

  it("gives an empty list when none of your people has answered", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERERS, { data: [] });

    expect(await listMixAnswerers(db, PROMPT.id)).toEqual([]);
    expect(fake.argsOf(ANSWERERS, "rpc")).toEqual([{ p_prompt_id: PROMPT.id }]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERERS, { error: DB_ERROR });

    await expectDbError(listMixAnswerers(db, PROMPT.id));
  });

  it("is offered from @/lib/db as well", async () => {
    const { fake, db } = answersDb();
    fake.answer(ANSWERERS, { data: ROWS });

    expect(data.listMixAnswerers).toBe(listMixAnswerers);
    expect(await data.listMixAnswerers(db, PROMPT.id)).toEqual(ROWS);
  });
});
