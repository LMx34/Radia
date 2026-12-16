// Shared parts for the Spotify connection's tests (src/features/spotify and
// src/app/api/spotify): the settings that switch it on, a stand-in for
// Spotify's two addresses (the token endpoint and /v1/me), and a small
// in-memory spotify_connections table, so the tests check what ends up stored
// rather than the exact shape of each query.
import { randomBytes } from "node:crypto";
import { inspect } from "node:util";
import { vi } from "vitest";
import { fake, type FakeError } from "../support/fake-supabase";
import { nextState } from "../support/next";

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

export const CLIENT_ID = "radia-test-client-id";
export const CLIENT_SECRET = "radia-test-client-secret-5f9c2e";
export const REDIRECT_URI = "http://127.0.0.1:3000/api/spotify/callback";
export const TOKEN_KEY = randomBytes(32).toString("base64");
export const ORIGIN = "http://127.0.0.1:3000";
export const STATE_COOKIE = "radia_spotify_oauth";

export const ALL_SETTINGS = {
  SPOTIFY_OAUTH_ENABLED: "true",
  SPOTIFY_OAUTH_CLIENT_ID: CLIENT_ID,
  SPOTIFY_OAUTH_CLIENT_SECRET: CLIENT_SECRET,
  SPOTIFY_OAUTH_REDIRECT_URI: REDIRECT_URI,
  SPOTIFY_TOKEN_KEY: TOKEN_KEY,
} as const;

export const SETTING_NAMES = Object.keys(ALL_SETTINGS) as (keyof typeof ALL_SETTINGS)[];

// Puts the feature's settings in process.env (Vitest puts them back after
// each test), with any changes given. A value of undefined removes it.
export function switchOn(changes: Partial<Record<keyof typeof ALL_SETTINGS, string | undefined>> = {}) {
  for (const name of SETTING_NAMES) {
    const value = name in changes ? changes[name] : ALL_SETTINGS[name];
    vi.stubEnv(name, value);
  }
}

export function switchOff() {
  for (const name of SETTING_NAMES) vi.stubEnv(name, undefined);
}

// The ways the switch can be off: each setting missing or empty, and the
// switch itself saying anything but "true".
export const OFF_SETTINGS: [string, Partial<Record<keyof typeof ALL_SETTINGS, string | undefined>>][] = [
  ...SETTING_NAMES.map((name): [string, Partial<Record<keyof typeof ALL_SETTINGS, string | undefined>>] => [`no ${name}`, { [name]: undefined }]),
  ...SETTING_NAMES.map((name): [string, Partial<Record<keyof typeof ALL_SETTINGS, string | undefined>>] => [`empty ${name}`, { [name]: "" }]),
  ["SPOTIFY_OAUTH_ENABLED=false", { SPOTIFY_OAUTH_ENABLED: "false" }],
  ["SPOTIFY_OAUTH_ENABLED=1", { SPOTIFY_OAUTH_ENABLED: "1" }],
  ["SPOTIFY_OAUTH_ENABLED=yes", { SPOTIFY_OAUTH_ENABLED: "yes" }],
];

// Signed in as far as every way the code might ask is concerned:
// getCurrentUser() (the stand-in's test user) and Supabase's getClaims().
export function claimsFor(userId: string) {
  fake().answer("auth:getClaims", { data: { claims: { sub: userId, role: "authenticated" } } });
}

// ---------------------------------------------------------------------------
// Spotify
// ---------------------------------------------------------------------------

export const TOKEN_URL = "https://accounts.spotify.com/api/token";
export const ME_URL = "https://api.spotify.com/v1/me";

export const FULL_SCOPE =
  "user-read-recently-played user-top-read user-read-currently-playing user-library-read playlist-modify-private playlist-modify-public";

// A request the code sent, with its body read.
export type SentRequest = { url: string; method: string; headers: Headers; body: string };

// What a stand-in address answers: a status and a JSON body, or a network
// failure ("network").
export type FakeReply = { status: number; body?: unknown } | "network";

export type SpotifyStandIn = {
  sent: SentRequest[];
  tokenCalls: () => SentRequest[];
  meCalls: () => SentRequest[];
  // Answers for each address, given out in turn (the last one repeats).
  token: (...replies: FakeReply[]) => void;
  me: (...replies: FakeReply[]) => void;
};

export function json(status: number, body: unknown): FakeReply {
  return { status, body };
}

// Replaces the global fetch with Spotify's two addresses. Anything else
// fails as a network error would.
export function fakeSpotify(): SpotifyStandIn {
  const sent: SentRequest[] = [];
  const queues: Record<"token" | "me", FakeReply[]> = {
    token: [
      json(200, {
        access_token: "ACCESS-NEW-111",
        token_type: "Bearer",
        scope: FULL_SCOPE,
        expires_in: 3600,
        refresh_token: "REFRESH-NEW-222",
      }),
    ],
    me: [json(200, { id: "spotify-user-1", display_name: "Ben on Spotify", images: [] })],
  };
  const take = (which: "token" | "me") => {
    const queue = queues[which];
    return queue.length > 1 ? queue.shift()! : queue[0];
  };

  const fetchStandIn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
    sent.push({ url: request.url, method: request.method, headers: request.headers, body });
    const address = request.url.split("?")[0];
    const which = address === TOKEN_URL ? "token" : address === ME_URL ? "me" : null;
    if (!which) throw new TypeError(`fetch failed (no stand-in for ${address})`);
    const reply = take(which);
    if (reply === "network") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchStandIn);

  return {
    sent,
    tokenCalls: () => sent.filter((request) => request.url.split("?")[0] === TOKEN_URL),
    meCalls: () => sent.filter((request) => request.url.split("?")[0] === ME_URL),
    token: (...replies) => {
      queues.token = replies;
    },
    me: (...replies) => {
      queues.me = replies;
    },
  };
}

// A form body as an object (the token endpoint takes form fields).
export function formFields(body: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body));
}

export function basicAuth(id = CLIENT_ID, secret = CLIENT_SECRET) {
  return `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
}

// ---------------------------------------------------------------------------
// The spotify_connections table
// ---------------------------------------------------------------------------

export type Row = Record<string, unknown>;

type Operation = "select" | "insert" | "upsert" | "update" | "delete";

export type ConnectionsTable = {
  rows: Row[];
  // Every write the code made: the operation and what it sent.
  writes: { operation: Operation; payload: unknown }[];
  // Makes the next write of any kind fail with this error.
  failWrites: (error: FakeError) => void;
  // Makes reads fail with this error.
  failReads: (error: FakeError) => void;
  rowFor: (userId: string) => Row | undefined;
};

const uniqueClash = (constraint: string): FakeError & { details: string; hint: null } => ({
  code: "23505",
  message: `duplicate key value violates unique constraint "${constraint}"`,
  details: "Key already exists.",
  hint: null,
});

// Swaps in an in-memory spotify_connections table, keyed by user_id with a
// unique spotify_user_id, as the database has it. Selects, inserts, upserts
// (on user_id unless told otherwise), updates and deletes work on it, with
// eq, neq, in and is filters. Every call is still recorded on the fake as
// "table:spotify_connections". Other tables go to the fake as usual.
export function connectionsTable(initial: Row[] = []): ConnectionsTable {
  const supabase = fake();
  const table: ConnectionsTable = {
    rows: initial.map((row) => ({ ...row })),
    writes: [],
    failWrites: (error) => {
      writeError = error;
    },
    failReads: (error) => {
      readError = error;
    },
    rowFor: (userId) => table.rows.find((row) => row.user_id === userId),
  };
  let writeError: FakeError | null = null;
  let readError: FakeError | null = null;

  const clash = (rows: Row[]): FakeError | null => {
    const users = new Set<unknown>();
    const accounts = new Set<unknown>();
    for (const row of rows) {
      if (users.has(row.user_id)) return uniqueClash("spotify_connections_pkey");
      users.add(row.user_id);
      if (row.spotify_user_id !== undefined && row.spotify_user_id !== null) {
        if (accounts.has(row.spotify_user_id)) return uniqueClash("spotify_connections_spotify_user_id_key");
        accounts.add(row.spotify_user_id);
      }
    }
    return null;
  };

  function builder() {
    const key = "table:spotify_connections";
    let operation: Operation | null = null;
    let payload: unknown = undefined;
    let options: Record<string, unknown> = {};
    let returning = false;
    let single: "single" | "maybeSingle" | null = null;
    const filters: ((row: Row) => boolean)[] = [];
    const record = (method: string, args: unknown[]) => supabase.calls.push({ key, method, args });

    const self: Record<string, unknown> = {};
    const chain = (method: string, effect?: (...args: unknown[]) => void) => {
      self[method] = (...args: unknown[]) => {
        record(method, args);
        effect?.(...args);
        return self;
      };
    };
    chain("select", () => {
      if (operation) returning = true;
      else operation = "select";
    });
    for (const write of ["insert", "upsert", "update"] as const) {
      chain(write, (value, opts) => {
        operation = write;
        payload = value;
        options = (opts as Record<string, unknown>) ?? {};
      });
    }
    chain("delete", () => {
      operation = "delete";
    });
    chain("eq", (column, value) => filters.push((row) => row[column as string] === value));
    chain("neq", (column, value) => filters.push((row) => row[column as string] !== value));
    chain("in", (column, values) => filters.push((row) => (values as unknown[]).includes(row[column as string])));
    chain("is", (column, value) => filters.push((row) => (row[column as string] ?? null) === value));
    chain("match", (values) =>
      filters.push((row) => Object.entries(values as Row).every(([column, value]) => row[column] === value)),
    );
    for (const method of ["order", "limit", "range", "filter", "not", "or", "gt", "gte", "lt", "lte", "like", "ilike"]) {
      chain(method);
    }
    chain("single", () => {
      single = "single";
    });
    chain("maybeSingle", () => {
      single = "maybeSingle";
    });

    const shape = (rows: Row[]) => {
      const copies = rows.map((row) => ({ ...row }));
      if (single === "maybeSingle") {
        if (copies.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows" } };
        return { data: copies[0] ?? null, error: null };
      }
      if (single === "single") {
        if (copies.length !== 1) return { data: null, error: { code: "PGRST116", message: "not one row" } };
        return { data: copies[0], error: null };
      }
      return { data: copies, error: null };
    };

    const run = () => {
      const matches = (row: Row) => filters.every((test) => test(row));
      if (operation === null || operation === "select") {
        if (readError) return { data: null, error: readError };
        return shape(table.rows.filter(matches));
      }
      table.writes.push({ operation, payload: structuredClone(payload) });
      if (writeError) {
        const error = writeError;
        writeError = null;
        return { data: null, error };
      }
      const before = table.rows.map((row) => ({ ...row }));
      let affected: Row[] = [];
      if (operation === "delete") {
        affected = table.rows.filter(matches);
        table.rows = table.rows.filter((row) => !matches(row));
      } else if (operation === "update") {
        table.rows = table.rows.map((row) => (matches(row) ? { ...row, ...(payload as Row) } : row));
        affected = table.rows.filter(matches);
      } else {
        const incoming = (Array.isArray(payload) ? payload : [payload]) as Row[];
        const conflictOn = String(options.onConflict ?? "user_id")
          .split(",")
          .map((column) => column.trim());
        for (const row of incoming) {
          const existing =
            operation === "upsert"
              ? table.rows.findIndex((stored) => conflictOn.every((column) => stored[column] === row[column]))
              : -1;
          if (existing >= 0) {
            if (options.ignoreDuplicates) continue;
            table.rows[existing] = { ...table.rows[existing], ...row };
            affected.push(table.rows[existing]);
          } else {
            table.rows.push({ ...row });
            affected.push(row);
          }
        }
      }
      const problem = clash(table.rows);
      if (problem) {
        table.rows = before;
        return { data: null, error: problem };
      }
      return returning ? shape(affected) : { data: null, error: null };
    };

    let result: { data: unknown; error: unknown } | undefined;
    self.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      result ??= run();
      return Promise.resolve({ ...result, count: null, status: result.error ? 400 : 200 }).then(resolve, reject);
    };
    return self;
  }

  const realFrom = supabase.client.from.bind(supabase.client);
  supabase.client.from = ((name: string) => {
    if (name !== "spotify_connections") return realFrom(name);
    supabase.calls.push({ key: "table:spotify_connections", method: "from", args: [name] });
    return builder();
  }) as typeof supabase.client.from;
  return table;
}

// A database function that returns rows (such as my_spotify_status): the
// rows as an array, or the first one when the code asks for .single() or
// .maybeSingle(). With an error, that instead.
export function rpcRows(name: string, answer: { rows?: Row[]; error?: FakeError }) {
  const supabase = fake();
  const realRpc = supabase.client.rpc.bind(supabase.client);
  supabase.client.rpc = ((called: string, args?: unknown) => {
    if (called !== name) return realRpc(called, args);
    const key = `rpc:${name}`;
    supabase.calls.push({ key, method: "rpc", args: [args] });
    let single = false;
    const self: Record<string, unknown> = {};
    for (const method of ["select", "eq", "limit", "order"]) {
      self[method] = (...rest: unknown[]) => {
        supabase.calls.push({ key, method, args: rest });
        return self;
      };
    }
    for (const method of ["single", "maybeSingle"]) {
      self[method] = (...rest: unknown[]) => {
        supabase.calls.push({ key, method, args: rest });
        single = true;
        return self;
      };
    }
    self.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      const rows = answer.rows ?? [];
      const result = answer.error
        ? { data: null, error: answer.error }
        : { data: single ? (rows[0] ?? null) : rows, error: null };
      return Promise.resolve({ ...result, count: null, status: answer.error ? 400 : 200 }).then(resolve, reject);
    };
    return self;
  }) as typeof supabase.client.rpc;
}

// ---------------------------------------------------------------------------
// Responses, cookies and logs
// ---------------------------------------------------------------------------

// Where a response sends the browser, or null if it isn't a redirect.
export function redirectOf(response: Response): URL | null {
  if (response.status < 300 || response.status >= 400) return null;
  const location = response.headers.get("location");
  return location ? new URL(location, ORIGIN) : null;
}

export type SetCookie = { name: string; value: string; attributes: Record<string, string> };

// The Set-Cookie headers of a response, read.
export function setCookies(response: Response): SetCookie[] {
  const lines = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return lines.map((line) => {
    const [pair, ...rest] = line.split(";");
    const at = pair.indexOf("=");
    const attributes: Record<string, string> = {};
    for (const part of rest) {
      const [name, ...value] = part.trim().split("=");
      attributes[name.toLowerCase()] = value.join("=");
    }
    return { name: pair.slice(0, at).trim(), value: pair.slice(at + 1).trim(), attributes };
  });
}

export function stateCookie(response: Response): SetCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name === STATE_COOKIE);
}

// Whether a response clears the state cookie: a Set-Cookie for it that has
// expired (Max-Age=0, or an Expires in the past) or is empty, or the cookie
// emptied through next/headers' cookies().
export function clearsStateCookie(response: Response): boolean {
  const cookie = stateCookie(response);
  if (cookie) {
    if (cookie.attributes["max-age"] === "0") return true;
    const expires = Date.parse(cookie.attributes.expires ?? "");
    if (!Number.isNaN(expires) && expires <= Date.now()) return true;
    return cookie.value === "" || cookie.value === '""';
  }
  return nextState.cookies.has(STATE_COOKIE) && nextState.cookies.get(STATE_COOKIE) === "";
}

// Everything written to the console during a test, as text, for checking
// that no secret or token leaks into the logs.
export function watchLogs() {
  const lines: string[] = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 6 }))).join(" "));
    });
  }
  return { text: () => lines.join("\n") };
}

// A scope list stored either as an array or as Spotify's space-separated
// string, as a sorted array.
export function scopeList(value: unknown): string[] {
  const list = Array.isArray(value) ? value.map(String) : String(value ?? "").split(/\s+/);
  return list.filter(Boolean).sort();
}

// A time stored as an ISO string (or a Date), in milliseconds.
export function timeOf(value: unknown): number {
  return value instanceof Date ? value.getTime() : Date.parse(String(value));
}
