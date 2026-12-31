// The data layer for answering the Midweek Mix (src/lib/db/mix.ts):
// getMyMixAnswer, one person's answer to one prompt (or null). It reads
// through the client it's given, so the database's rules apply, and throws a
// DbError on a database error.
import { describe, expect, it } from "vitest";
import * as data from "@/lib/db";
import { getMyMixAnswer } from "@/lib/db/mix";
import { fake as sharedFake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { DB_ERROR, expectDbError, filtersOn, newDb } from "../lib/db/helpers";
import { answerLikeSupabase, answerRow, PROMPT } from "./answer-kit";

const ANSWERS = "table:mix_answers";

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
