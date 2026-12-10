// The current Midweek Mix prompt (getCurrentMixPrompt in src/lib/db/mix.ts):
// the readable prompt with the latest opens_at, newest first, one row, or
// null. It reads through the client it's given (the signed-in person's), so
// the database's rules decide which prompts are readable: ones that haven't
// opened yet never are. It reads nothing but the prompts.
import { describe, expect, it } from "vitest";
import * as data from "@/lib/db";
import { getCurrentMixPrompt } from "@/lib/db/mix";
import { mixState } from "@/features/mix/state";
import { fake as sharedFake, type FakeError } from "../support/fake-supabase";
import { DB_ERROR, expectDbError, newDb, orderingOn } from "../lib/db/helpers";

const KEY = "table:mix_prompts";

type Prompt = {
  id: string;
  prompt: string;
  opens_on: string;
  opens_at: string | null;
  closes_at: string | null;
  created_at: string;
};

const brisbane = (local: string) => Date.parse(`${local}+10:00`);
const stored = (local: string) => new Date(brisbane(local)).toISOString().replace(".000Z", "+00:00");

// A real prompt, Tuesday 15 December 2026 (Tuesday 00:00:00 to Thursday
// 23:59:59, Brisbane time).
const REAL: Prompt = {
  id: "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21",
  prompt: "A song that sounds like summer",
  opens_on: "2026-12-15",
  opens_at: stored("2026-12-15T00:00:00"),
  closes_at: stored("2026-12-17T23:59:59"),
  created_at: "2026-12-10T01:00:00+00:00",
};

// A ten-minute test prompt on the test project, opened after the real one.
const TEST_PROMPT: Prompt = {
  id: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b",
  prompt: "A test prompt",
  opens_on: "2026-12-15",
  opens_at: stored("2026-12-16T10:00:00"),
  closes_at: stored("2026-12-16T10:10:00"),
  created_at: "2026-12-15T23:59:00+00:00",
};

// The data layer's fake client, answering with the rows the database would
// send back for the query: a list, or (if the query asked for a single row
// with maybeSingle() or single()) that one row or null, as Supabase does.
function promptsDb(rows: Prompt[], error?: FakeError) {
  const { fake, db } = newDb();
  const client = fake.client as unknown as { from: (table: string) => Record<string, unknown> };
  const from = client.from;
  client.from = (table: string) => {
    const query = from(table);
    const then = query.then as (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
    query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      then((result) => resolve(shaped(result as { data: unknown; error: FakeError | null; count: number | null })), reject);
    return query;
  };
  fake.answer(KEY, { data: rows, error: error ?? null });

  function shaped(result: { data: unknown; error: FakeError | null; count: number | null }) {
    if (result.error) return result;
    const list = (result.data as Prompt[] | null) ?? [];
    const asked = fake.callsFor(KEY).map((call) => call.method);
    if (asked.includes("maybeSingle")) {
      if (list.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows returned" }, count: null };
      return { ...result, data: list[0] ?? null };
    }
    if (asked.includes("single")) {
      if (list.length !== 1) return { data: null, error: { code: "PGRST116", message: "no rows returned" }, count: null };
      return { ...result, data: list[0] };
    }
    return result;
  }

  return { fake, db };
}

// Whether the query asked for at most one row: .limit(1) or .range(0, 0).
function asksForOneRow(fake: ReturnType<typeof newDb>["fake"]) {
  return fake
    .callsFor(KEY)
    .some(
      (call) =>
        (call.method === "limit" && call.args[0] === 1) ||
        (call.method === "range" && call.args[0] === 0 && call.args[1] === 0),
    );
}

const FILTERS = new Set(["eq", "neq", "in", "is", "lt", "lte", "gt", "gte", "like", "ilike", "match", "filter", "not", "or"]);

describe("getCurrentMixPrompt", () => {
  it("reads the prompt with the latest opens_at, newest first and one row, through the client it's given", async () => {
    const { fake, db } = promptsDb([REAL]);

    expect(await getCurrentMixPrompt(db)).toEqual(REAL);
    expect(orderingOn(fake, KEY)[0]).toEqual(["opens_at", expect.objectContaining({ ascending: false })]);
    expect(asksForOneRow(fake)).toBe(true);
    // Only the prompts, and never through a client of its own.
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.calls.map((call) => call.key).filter((key) => key !== KEY)).toEqual([]);
    expect(sharedFake().calls).toEqual([]);
  });

  it("returns null when no prompt has opened yet (none is readable)", async () => {
    const { fake, db } = promptsDb([]);

    expect(await getCurrentMixPrompt(db)).toBeNull();
    expect(fake.wasCalled(KEY)).toBe(true);
  });

  it("keeps a test prompt that has closed as the current mix, even while an older real prompt is still open", async () => {
    // The database sends back the test prompt: it has the latest opens_at.
    const { fake, db } = promptsDb([TEST_PROMPT]);
    const now = brisbane("2026-12-16T10:30:00");

    const current = await getCurrentMixPrompt(db);

    expect(current).toEqual(TEST_PROMPT);
    expect(mixState(current, now)).toBe("closed");
    // Chosen by opens_at alone: never by whether a prompt is still open.
    expect(orderingOn(fake, KEY)[0]).toEqual(["opens_at", expect.objectContaining({ ascending: false })]);
    const closesAtFilters = fake
      .callsFor(KEY)
      .filter((call) => FILTERS.has(call.method) && JSON.stringify(call.args).includes("closes_at"));
    expect(closesAtFilters).toEqual([]);
  });

  it("throws a DbError when the database returns an error", async () => {
    const { db } = promptsDb([], DB_ERROR);

    await expectDbError(getCurrentMixPrompt(db));
  });

  it("is offered from @/lib/db as well", async () => {
    const { db } = promptsDb([REAL]);

    expect(data.getCurrentMixPrompt).toBe(getCurrentMixPrompt);
    expect(await data.getCurrentMixPrompt(db)).toEqual(REAL);
  });
});
