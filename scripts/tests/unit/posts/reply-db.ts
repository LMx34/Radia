// Shared by the reply tests (posts/replies-actions, mix/replies-actions): a
// small pretend database that answers each query from rows the test gives
// it, so the tests don't fix the order of the code's queries or how they're
// written.
//
// - Reads (anything without insert, update or delete) give back the rows of
//   that table matching every .eq(), .match() and .in() filter: one row (or
//   null) after .single() or .maybeSingle(), otherwise a list. Columns asked
//   for with .select() are ignored: whole rows come back.
// - Inserts are recorded (insertsInto) and answered with { id: newId } when
//   the code asks for the row back (.select()), or an error set with
//   failInserts().
// - Reads of a table can be made to fail with failReads().
// - rpc() answers { data: null }, or what gives() says: a value, or a function
//   of the arguments; or an error set with failRpc(). Every call is in
//   rpcCalls().
import type { FakeError } from "../support/fake-supabase";

type Row = Record<string, unknown>;
type Call = { method: string; args: unknown[] };
export type Query = { table: string; calls: Call[] };

const METHODS = [
  "select", "insert", "upsert", "update", "delete",
  "eq", "neq", "in", "is", "lt", "lte", "gt", "gte", "like", "ilike",
  "order", "limit", "range", "match", "filter", "not", "or",
  "maybeSingle", "single", "returns", "throwOnError", "abortSignal",
] as const;

export function createReplyDb() {
  const rows = new Map<string, Row[]>();
  const queries: Query[] = [];
  const insertErrors = new Map<string, FakeError>();
  const readErrors = new Map<string, FakeError>();
  const newIds = new Map<string, string[]>();
  const functions = new Map<string, unknown>();
  const functionErrors = new Map<string, FakeError>();
  const asks: { name: string; args: unknown }[] = [];

  function kind(query: Query) {
    const methods = query.calls.map((call) => call.method);
    if (methods.includes("insert") || methods.includes("upsert")) return "insert";
    if (methods.includes("update")) return "update";
    if (methods.includes("delete")) return "delete";
    return "read";
  }

  function matches(row: Row, calls: Call[]) {
    return calls.every((call) => {
      if (call.method === "eq") return row[call.args[0] as string] === call.args[1];
      if (call.method === "match") {
        return Object.entries(call.args[0] as Row).every(([column, value]) => row[column] === value);
      }
      if (call.method === "in") return (call.args[1] as unknown[]).includes(row[call.args[0] as string]);
      return true;
    });
  }

  function answer(query: Query): { data: unknown; error: FakeError | null; count: number | null } {
    const methods = query.calls.map((call) => call.method);
    const single = methods.includes("single") || methods.includes("maybeSingle");
    const type = kind(query);
    if (type === "insert") {
      const error = insertErrors.get(query.table);
      if (error) return { data: null, error, count: null };
      if (!methods.includes("select")) return { data: null, error: null, count: null };
      const queue = newIds.get(query.table) ?? [];
      const id = queue.length > 1 ? queue.shift() : queue[0];
      const row = { id: id ?? null };
      return { data: single ? row : [row], error: null, count: null };
    }
    if (type !== "read") return { data: single ? null : [], error: null, count: null };
    const error = readErrors.get(query.table);
    if (error) return { data: null, error, count: null };
    const found = (rows.get(query.table) ?? []).filter((row) => matches(row, query.calls));
    if (single) {
      if (found.length === 0 && methods.includes("single")) {
        return { data: null, error: { code: "PGRST116", message: "no rows" }, count: null };
      }
      return { data: found[0] ?? null, error: null, count: null };
    }
    return { data: found, error: null, count: found.length };
  }

  function from(table: string) {
    const query: Query = { table, calls: [] };
    queries.push(query);
    const builder: Record<string, unknown> = {};
    for (const method of METHODS) {
      builder[method] = (...args: unknown[]) => {
        query.calls.push({ method, args });
        return builder;
      };
    }
    let result: ReturnType<typeof answer> | undefined;
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      result ??= answer(query);
      return Promise.resolve(result).then(resolve, reject);
    };
    return builder;
  }

  const client = {
    from,
    rpc(name: string, args?: unknown) {
      const query: Query = { table: `rpc:${name}`, calls: [{ method: "rpc", args: [args] }] };
      queries.push(query);
      asks.push({ name, args });
      const given = functions.get(name) ?? null;
      const error = functionErrors.get(name) ?? null;
      const data = error ? null : typeof given === "function" ? given(args) : given;
      const result = { data, error, count: null };
      return { then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    },
  };

  return {
    client,
    // What a database function answers.
    gives(name: string, value: unknown) {
      functions.set(name, value);
    },
    failRpc(name: string, error: FakeError) {
      functionErrors.set(name, error);
    },
    rpcCalls: (name: string) => asks.filter((ask) => ask.name === name).map((ask) => ask.args),
    // The rows a table holds (as the signed-in person can read them).
    holds(table: string, tableRows: Row[]) {
      rows.set(table, tableRows);
    },
    // The ids new rows in a table get, in turn (the last one repeats).
    givesIds(table: string, ...ids: string[]) {
      newIds.set(table, ids);
    },
    failInserts(table: string, error: FakeError) {
      insertErrors.set(table, error);
    },
    failReads(table: string, error: FakeError) {
      readErrors.set(table, error);
    },
    // Every row the code inserted into a table, in order.
    insertsInto(table: string): unknown[] {
      return queries
        .filter((query) => query.table === table)
        .flatMap((query) => query.calls.filter((call) => call.method === "insert" || call.method === "upsert"))
        .flatMap((call) => (Array.isArray(call.args[0]) ? call.args[0] : [call.args[0]]));
    },
    // Whether the code read (or wrote) a table at all.
    used(table: string) {
      return queries.some((query) => query.table === table);
    },
    queries,
  };
}

export type ReplyDb = ReturnType<typeof createReplyDb>;
