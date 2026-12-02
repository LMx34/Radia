// A pretend Supabase client for unit tests. It records every call the code
// makes and answers with whatever the test queued, so no database is needed.
//
//   fake().answer("table:picks", { data: [...] })     each query on picks
//   fake().answer("rpc:add_friend", { data: [...] })  each call of that function
//   fake().answer("storage:avatars:upload", { error: { message: "full" } })
//   fake().answer("auth:getClaims", { data: { claims } })
//
// Several answers for one key are given out in turn, and the last one keeps
// being given after that. Anything not queued answers { data: null, error: null }.
// setup.ts makes both createClient() and createAdminClient() return the
// current fake, and starts a fresh one before every test.

export type FakeError = { code?: string; message: string };
export type FakeAnswer = { data?: unknown; error?: FakeError | null; count?: number | null };
export type Call = { key: string; method: string; args: unknown[] };

const QUERY_METHODS = [
  "select", "insert", "upsert", "update", "delete",
  "eq", "neq", "in", "is", "lt", "lte", "gt", "gte", "like", "ilike",
  "order", "limit", "range", "match", "filter", "not", "or",
  "maybeSingle", "single",
] as const;

export function createFakeSupabase() {
  const calls: Call[] = [];
  const answers = new Map<string, FakeAnswer[]>();

  function next(key: string) {
    const queue = answers.get(key);
    const found = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    return { data: found?.data ?? null, error: found?.error ?? null, count: found?.count ?? null };
  }

  // A query: every method is recorded and returns the query again, and
  // awaiting it gives the next answer for its key.
  function query(key: string) {
    const builder: Record<string, unknown> = {};
    for (const method of QUERY_METHODS) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ key, method, args });
        return builder;
      };
    }
    let result: ReturnType<typeof next> | undefined;
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      result ??= next(key);
      return Promise.resolve(result).then(resolve, reject);
    };
    return builder;
  }

  function call(key: string, method: string, args: unknown[]) {
    calls.push({ key, method, args });
    return Promise.resolve(next(key));
  }

  const client = {
    from(table: string) {
      calls.push({ key: `table:${table}`, method: "from", args: [table] });
      return query(`table:${table}`);
    },
    rpc(name: string, args?: unknown) {
      calls.push({ key: `rpc:${name}`, method: "rpc", args: [args] });
      return query(`rpc:${name}`);
    },
    storage: {
      from(bucket: string) {
        const key = (method: string) => `storage:${bucket}:${method}`;
        return {
          upload: (...args: unknown[]) => call(key("upload"), "upload", args),
          remove: (...args: unknown[]) => call(key("remove"), "remove", args),
          download: (...args: unknown[]) => call(key("download"), "download", args),
          list: (...args: unknown[]) => call(key("list"), "list", args),
        };
      },
    },
    auth: {
      getClaims: (...args: unknown[]) => call("auth:getClaims", "getClaims", args),
      signInWithPassword: (...args: unknown[]) => call("auth:signInWithPassword", "signInWithPassword", args),
      signOut: (...args: unknown[]) => call("auth:signOut", "signOut", args),
      admin: {
        createUser: (...args: unknown[]) => call("auth:admin:createUser", "createUser", args),
      },
    },
  };

  return {
    client,
    calls,
    answer(key: string, ...results: FakeAnswer[]) {
      answers.set(key, results);
    },
    // The calls made for one key, e.g. callsFor("table:picks").
    callsFor(key: string) {
      return calls.filter((recorded) => recorded.key === key);
    },
    // The arguments of the first call of `method` for `key`, if there was one.
    argsOf(key: string, method: string) {
      return calls.find((recorded) => recorded.key === key && recorded.method === method)?.args;
    },
    wasCalled(key: string) {
      return calls.some((recorded) => recorded.key === key);
    },
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;

// Kept on globalThis, so a test that reloads modules (vi.resetModules) still
// shares one fake with the code it reloads.
const shared = globalThis as typeof globalThis & { radiaFakeSupabase?: FakeSupabase };

export function fake(): FakeSupabase {
  shared.radiaFakeSupabase ??= createFakeSupabase();
  return shared.radiaFakeSupabase;
}

export function resetFake() {
  shared.radiaFakeSupabase = createFakeSupabase();
}
