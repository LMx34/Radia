// A pretend database for the admin centre's tests. Unlike ../support/fake-supabase,
// which gives answers out in turn, this one answers each function from its
// arguments, so a test doesn't depend on the order the calls are made in.
//
//   vi.mock("@/lib/supabase/server", () => import("./database"));
//   vi.mock("@/lib/supabase/admin", () => import("./database"));
//
//   database.answer("admin_cohorts", [...rows])
//   database.answer("admin_churn", (args) => [...rows])
//   database.fail("admin_churn", { code: "42501", message: "Admins only" })
type Args = Record<string, unknown>;
type DatabaseError = { code?: string; message: string };
type Result = { data: unknown; error: DatabaseError | null };

const state = {
  answers: new Map<string, (args: Args) => Result>(),
  calls: [] as { name: string; args: Args }[],
  secretKeyUses: 0,
};

const toRows = (answer: unknown[] | ((args: Args) => unknown[] | null) | null, args: Args) =>
  typeof answer === "function" ? answer(args) : answer;

export const database = {
  reset() {
    state.answers.clear();
    state.calls = [];
    state.secretKeyUses = 0;
  },
  answer(name: string, answer: unknown[] | ((args: Args) => unknown[] | null) | null) {
    state.answers.set(name, (args) => ({ data: toRows(answer, args), error: null }));
  },
  answers(all: Record<string, unknown[] | ((args: Args) => unknown[] | null) | null>) {
    for (const [name, answer] of Object.entries(all)) database.answer(name, answer);
  },
  // Every call of `name` fails, or only those whose arguments pass `when`.
  fail(name: string, error: DatabaseError, when: (args: Args) => boolean = () => true) {
    const before = state.answers.get(name) ?? (() => ({ data: null, error: null }));
    state.answers.set(name, (args) => (when(args) ? { data: null, error } : before(args)));
  },
  // The calls made, each as its name and its arguments.
  get calls() {
    return state.calls;
  },
  argsFor: (name: string) => state.calls.filter((call) => call.name === name).map((call) => call.args),
  // The same calls in a fixed order, so that they compare whatever order they were made in.
  sorted: (calls: { name: string; args: Args }[]) => calls.map((call) => `${call.name} ${JSON.stringify(call.args)}`).sort(),
  // How many times the secret-key client was asked for.
  get secretKeyUses() {
    return state.secretKeyUses;
  },
};

const client = {
  rpc(name: string, args?: Args) {
    const given = args ?? {};
    state.calls.push({ name, args: given });
    return Promise.resolve(state.answers.get(name)?.(given) ?? { data: null, error: null });
  },
};

// Stands in for "@/lib/supabase/server".
export const createClient = async () => client;

// Stands in for "@/lib/supabase/admin".
export const createAdminClient = () => {
  state.secretKeyUses += 1;
  return client;
};
