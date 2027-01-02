// A pretend database for the pages in this folder's tests. It answers a
// query as Supabase would, from the rows a test gives it: only the columns
// and embedded rows asked for (under the names asked for), only the rows the
// filters match, in the order asked for. So the tests don't fix how a query
// is written, but one that forgets a column, a filter or an order shows.
//
// A row holds its embedded rows under their table's name:
//   { id, body, profiles: { display_name, avatar_url } }
//
// A function answers with the rows it's given, or with what a test works out
// from its arguments (throw a Refusal to have it refuse).
type Row = Record<string, unknown>;
type Failure = { code: string; message: string };
type Asked = { select: string; tests: ((row: Row) => boolean)[]; orders: { by: string; up: boolean; within?: string }[]; one: "maybe" | "must" | null; head: boolean; limit: number };

let tables = new Map<string, Row[]>();
let functions = new Map<string, unknown>();
let failures = new Map<string, Failure>();
let requests: string[] = [];

export const database = {
  reset() {
    tables = new Map();
    functions = new Map();
    failures = new Map();
    requests = [];
  },
  holds: (table: string, rows: Row[]) => void tables.set(table, rows),
  gives: (name: string, rows: unknown) => void functions.set(name, rows),
  fail: (name: string) => void failures.set(name, { code: "XX000", message: "the database is down" }),
  // How many requests were made for each table and function.
  requests: () => requests.reduce<Record<string, number>>((all, name) => ({ ...all, [name]: (all[name] ?? 0) + 1 }), {}),
};

// What a function throws to refuse, as the database would.
export class Refusal extends Error {
  constructor(readonly code: string) {
    super(`refused (${code})`);
  }
}

export const createClient = async () => ({
  from: (table: string) => query(table, () => tables.get(table) ?? []),
  rpc: (name: string, args: Record<string, unknown> = {}) =>
    query(name, () => {
      const given = functions.get(name) ?? null;
      return typeof given === "function" ? given(args) : given;
    }),
});

// "id, author:profiles!fk(name, photo)" as [["id"], ["author", "profiles", "name, photo"]].
function parts(select: string): string[][] {
  const pieces: string[] = [];
  let depth = 0;
  let piece = "";
  for (const letter of select) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    if (letter === "," && depth === 0) {
      pieces.push(piece);
      piece = "";
    } else piece += letter;
  }
  return [...pieces, piece]
    .map((one) => one.trim())
    .filter(Boolean)
    .map((one) => {
      const embedded = /^(?:(\w+):)?(\w+)(?:!\w+)*\s*\(([\s\S]*)\)$/.exec(one);
      return embedded ? [embedded[1] ?? embedded[2]!, embedded[2]!, embedded[3]!] : [one];
    });
}

function sorted(rows: Row[], orders: Asked["orders"]) {
  return [...rows].sort((a, b) => {
    for (const { by, up } of orders) {
      const [one, other] = [String(a[by]), String(b[by])];
      if (one !== other) return one < other === up ? -1 : 1;
    }
    return 0;
  });
}

function shaped(row: Row, select: string, orders: Asked["orders"]): Row {
  const given: Row = {};
  for (const [name, table, columns] of parts(select)) {
    if (name === "*") {
      for (const [column, value] of Object.entries(row)) if (typeof value !== "object" || value === null || column === "music") given[column] = value;
      continue;
    }
    const from = table ?? name!;
    if (!(from in row)) throw new Error(`Test set-up: the rows have no "${from}".`);
    const value = row[from];
    if (!table) given[name!] = value;
    else if (Array.isArray(value)) {
      const within = orders.filter((order) => order.within === table || order.within === name);
      given[name!] = sorted(value as Row[], within).map((one) => shaped(one, columns!, []));
    } else given[name!] = value === null ? null : shaped(value as Row, columns!, []);
  }
  return given;
}

function query(name: string, held: () => unknown) {
  requests.push(name);
  const asked: Asked = { select: "*", tests: [], orders: [], one: null, head: false, limit: Infinity };
  const same = (a: unknown, b: unknown) =>
    a === b || (typeof a === "string" && typeof b === "string" && /^\d{4}-\d\d-\d\dT/.test(a) && Date.parse(a) === Date.parse(b));

  function answer() {
    const failure = failures.get(name);
    if (failure) return { data: null, error: failure, count: null };
    let rows: unknown;
    try {
      rows = held();
    } catch (refusal) {
      if (!(refusal instanceof Refusal)) throw refusal;
      return { data: null, error: { code: refusal.code, message: refusal.message }, count: null };
    }
    if (!Array.isArray(rows)) return { data: rows, error: null, count: null };
    const found = sorted(rows.filter((row: Row) => asked.tests.every((test) => test(row))), asked.orders.filter((order) => !order.within)).slice(0, asked.limit);
    const data = asked.head ? null : found.map((row) => shaped(row, asked.select, asked.orders));
    if (!asked.one || !data) return { data, error: null, count: found.length };
    if (data.length > 1 || (data.length === 0 && asked.one === "must")) return { data: null, error: { code: "PGRST116", message: "not one row" }, count: null };
    return { data: data[0] ?? null, error: null, count: null };
  }

  const builder = {
    select(columns = "*", { head = false } = {}) {
      asked.select = columns;
      asked.head = head;
      return builder;
    },
    eq: (column: string, value: unknown) => where((row) => same(row[column], value)),
    in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
    lte: (column: string, value: string) => where((row) => Date.parse(String(row[column])) <= Date.parse(value)),
    or: () => builder,
    order(by: string, { ascending = true, referencedTable }: { ascending?: boolean; referencedTable?: string } = {}) {
      asked.orders.push({ by, up: ascending, within: referencedTable });
      return builder;
    },
    limit(most: number) {
      asked.limit = most;
      return builder;
    },
    maybeSingle() {
      asked.one = "maybe";
      return builder;
    },
    single() {
      asked.one = "must";
      return builder;
    },
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      new Promise((done) => done(answer())).then(resolve, reject),
  };
  function where(test: (row: Row) => boolean) {
    asked.tests.push(test);
    return builder;
  }
  return builder;
}
