// A pretend database for the Radia Agents tests. Like ../admin/database.ts it
// answers each function from its arguments, and it also notes whose client
// made each call: the logged-in person's ("user") or the secret key's
// ("server").
//
//   vi.mock("@/lib/supabase/server", () => import("./database"));
//   vi.mock("@/lib/supabase/admin", () => import("./database"));
//
//   database.answer("agent_search_pull_requests", [...rows])
//   database.answer("agent_query", (args) => [...rows])
//   database.fail("agent_query", { code: "42501", message: "Not allowed" })
//   database.throwFrom("agent_query", new Error("fetch failed"))
//   database.handle("agent_query", (args, by) => ({ data, error }))
type Args = Record<string, unknown>;
type DatabaseError = { code?: string; message: string };
export type Result = { data: unknown; error: DatabaseError | null };
export type Client = "user" | "server";
type Rows = unknown[] | ((args: Args) => unknown[]);
export type Call = { name: string; args: Args; by: Client };

const state = { answers: new Map<string, (args: Args, by: Client) => Result>(), calls: [] as Call[] };

export const database = {
  reset() {
    state.answers.clear();
    state.calls = [];
    // Everyone starts as an admin.
    state.answers.set("is_admin", () => ({ data: true, error: null }));
  },
  answer(name: string, rows: Rows) {
    state.answers.set(name, (args) => ({ data: typeof rows === "function" ? rows(args) : rows, error: null }));
  },
  answers(all: Record<string, Rows>) {
    for (const [name, rows] of Object.entries(all)) database.answer(name, rows);
  },
  fail(name: string, error: DatabaseError) {
    state.answers.set(name, () => ({ data: null, error }));
  },
  throwFrom(name: string, error: Error) {
    state.answers.set(name, () => {
      throw error;
    });
  },
  // Everything about the answer, an error included, from the arguments and who's asking.
  handle(name: string, answer: (args: Args, by: Client) => Result) {
    state.answers.set(name, answer);
  },
  notAnAdmin() {
    state.answers.set("is_admin", () => ({ data: false, error: null }));
  },
  callsOf: (name: string) => state.calls.filter((call) => call.name === name),
  // Every call but the admin check.
  get dataCalls() {
    return state.calls.filter((call) => call.name !== "is_admin");
  },
};

// A request that hasn't been sent yet: awaiting it gives the rows, and
// single() or maybeSingle() the one row, as Supabase's client does.
function request(answer: () => Result) {
  const run = async () => answer();
  const first = async () => {
    const { data, error } = await run();
    return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
  };
  const builder: Record<string, unknown> = {
    single: first,
    maybeSingle: first,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => run().then(resolve, reject),
  };
  for (const method of ["select", "eq", "in", "order", "limit", "range", "abortSignal"]) builder[method] = () => builder;
  return builder;
}

const clientOf = (by: Client) => ({
  rpc(name: string, args: Args = {}) {
    state.calls.push({ name, args, by });
    return request(() => state.answers.get(name)?.(args, by) ?? { data: null, error: null });
  },
  from(table: string) {
    state.calls.push({ name: `table:${table}`, args: {}, by });
    return request(() => state.answers.get(`table:${table}`)?.({}, by) ?? { data: [], error: null });
  },
});

// Stands in for "@/lib/supabase/server".
export const createClient = async () => clientOf("user");

// Stands in for "@/lib/supabase/admin".
export const createAdminClient = () => clientOf("server");
