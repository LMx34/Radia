// Shared by the data-layer tests: a fresh fake Supabase client of its own
// (not the one createClient() gives out, so a function that made its own
// client instead of using `db` would be caught), and ways to read back what
// a query asked for without fixing how it was written.
import { expect } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "../../support/fake-supabase";
import type { Db } from "@/lib/db/types";
import { DbError } from "@/lib/db/errors";

export function newDb(): { fake: FakeSupabase; db: Db } {
  const fake = createFakeSupabase();
  return { fake, db: fake.client as unknown as Db };
}

// The equality filters on one table's queries, whether written as
// .eq(column, value) or .match({ column: value }).
export function filtersOn(fake: FakeSupabase, key: string): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  for (const call of fake.callsFor(key)) {
    if (call.method === "eq") filters[call.args[0] as string] = call.args[1];
    if (call.method === "match") Object.assign(filters, call.args[0] as Record<string, unknown>);
  }
  return filters;
}

// The rows given to insert(), whether as one object or a list.
export function insertedInto(fake: FakeSupabase, key: string): unknown[] {
  const args = fake.argsOf(key, "insert");
  if (!args) return [];
  return Array.isArray(args[0]) ? args[0] : [args[0]];
}

export function methodsOn(fake: FakeSupabase, key: string): string[] {
  return fake.callsFor(key).map((call) => call.method);
}

// The arguments of every .order() on one table's queries.
export function orderingOn(fake: FakeSupabase, key: string): unknown[][] {
  return fake.callsFor(key).filter((call) => call.method === "order").map((call) => call.args);
}

export const DB_ERROR = { code: "42501", message: "permission denied for table" };

// The promise rejects with a DbError carrying the database's code and
// message, and a message that also says what was being done.
export async function expectDbError(promise: Promise<unknown>, error: { code?: string; message: string } = DB_ERROR) {
  const thrown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(thrown, "should reject with a DbError").toBeInstanceOf(DbError);
  const dbError = thrown as DbError;
  expect(dbError.code).toBe(error.code ?? null);
  expect(dbError.message).toContain(error.message);
  expect(dbError.message.length).toBeGreaterThan(error.message.length);
}
