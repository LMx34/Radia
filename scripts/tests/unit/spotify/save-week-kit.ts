// Shared parts for the tests of saving the latest revealed week to Spotify
// (src/features/spotify/save-week-server.ts and the Spotify calls it makes):
// - a stand-in for the Spotify addresses it uses (the token endpoint, making
//   a playlist, setting and adding its songs, uploading its cover, and
//   asking whether a playlist is in the person's library);
// - small in-memory tables that can sit on either Supabase client: the fake
//   behind createAdminClient() (the secret key) or a second fake standing in
//   for the person's own login (createClient()), so a test can tell which
//   client read what. Unlike listening-kit's tables, a key treats empty
//   (null) values as equal, as the spec's "one per person, week and target,
//   the Feed's null group included" does.
import { vi } from "vitest";
import { runAfter } from "../support/next";
import type { FakeError, FakeSupabase } from "../support/fake-supabase";
import type { Row } from "./kit";

// ---------------------------------------------------------------------------
// Spotify
// ---------------------------------------------------------------------------

export const TOKEN_URL = "https://accounts.spotify.com/api/token";
export const API = "https://api.spotify.com";

export type Route = "token" | "create" | "replace" | "add" | "image" | "contains" | "other";

export type WebRequest = {
  url: URL;
  method: string;
  authorization: string | null;
  token: string | null;
  // The Content-Type header as sent.
  contentType: string | null;
  // The body as sent, and read as JSON when it is JSON.
  raw: string;
  body: unknown;
};

export type WebReply = { status: number; body?: unknown } | "network";

export const answer = (status: number, body?: unknown): WebReply => ({ status, body });

// Which of Spotify's addresses a request is for.
export function routeOf(method: string, url: URL): Route {
  if (url.origin + url.pathname === TOKEN_URL) return "token";
  if (url.origin !== API) return "other";
  if (method === "POST" && url.pathname === "/v1/me/playlists") return "create";
  if (method === "PUT" && /^\/v1\/playlists\/[^/]+\/items$/.test(url.pathname)) return "replace";
  if (method === "POST" && /^\/v1\/playlists\/[^/]+\/items$/.test(url.pathname)) return "add";
  if (method === "PUT" && /^\/v1\/playlists\/[^/]+\/images$/.test(url.pathname)) return "image";
  if (method === "GET" && url.pathname === "/v1/me/library/contains") return "contains";
  return "other";
}

// The playlist ID in a /v1/playlists/{id}/items address.
export function playlistIdOf(request: WebRequest): string | null {
  return /^\/v1\/playlists\/([^/]+)\/items$/.exec(request.url.pathname)?.[1] ?? null;
}

// The playlist ID in a /v1/playlists/{id}/images address.
export function imagePlaylistIdOf(request: WebRequest): string | null {
  return /^\/v1\/playlists\/([^/]+)\/images$/.exec(request.url.pathname)?.[1] ?? null;
}

// The song URIs a set or add request sent: in the JSON body's `uris`, or in
// the address's `uris` (comma-separated), as Spotify accepts either.
export function urisOf(request: WebRequest | undefined): string[] | null {
  if (!request) return null;
  const fromBody = (request.body as { uris?: unknown } | null)?.uris;
  if (Array.isArray(fromBody)) return fromBody.map(String);
  const fromUrl = request.url.searchParams.get("uris");
  return fromUrl === null ? null : fromUrl.split(",");
}

export type SpotifyWeb = {
  sent: WebRequest[];
  to: (route: Route) => WebRequest[];
  // Requests to Spotify's Web API (not the token endpoint).
  apiCalls: () => WebRequest[];
  // How each address answers. Anything not given fails as a network error would.
  reply: Partial<Record<Route, (request: WebRequest) => WebReply>>;
  // The IDs of the playlists made, in turn.
  created: string[];
};

// New playlists' IDs, in the order Spotify makes them.
export const NEW_PLAYLIST_IDS = ["NewPlaylist00000000001", "NewPlaylist00000000002", "NewPlaylist00000000003"];

// Replaces the global fetch with a stand-in for Spotify. By default: a token
// refresh succeeds, making a playlist gives the next of NEW_PLAYLIST_IDS,
// setting and adding songs succeed, uploading a cover is accepted (202), and
// every playlist is in the library.
export function fakeSpotifyWeb(): SpotifyWeb {
  let made = 0;
  const web: SpotifyWeb = {
    sent: [],
    to: (route) => web.sent.filter((request) => routeOf(request.method, request.url) === route),
    apiCalls: () => web.sent.filter((request) => request.url.origin === API),
    created: [],
    reply: {
      token: () => answer(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", expires_in: 3600 }),
      create: (request) => {
        const id = NEW_PLAYLIST_IDS[made++] ?? `NewPlaylist${String(made).padStart(11, "0")}`;
        web.created.push(id);
        const name = (request.body as { name?: unknown } | null)?.name;
        return answer(201, {
          id,
          name,
          type: "playlist",
          public: false,
          external_urls: { spotify: `https://open.spotify.com/playlist/${id}` },
        });
      },
      replace: () => answer(200, { snapshot_id: "snapshot-1" }),
      add: () => answer(201, { snapshot_id: "snapshot-2" }),
      image: () => answer(202),
      contains: () => answer(200, [true]),
    },
  };
  const fetchStandIn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : null;
    const raw = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
    let body: unknown = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    const contentType = request.headers.get("content-type");
    const sent: WebRequest = { url: new URL(request.url), method: request.method, authorization, token, contentType, raw, body };
    web.sent.push(sent);
    const reply = web.reply[routeOf(sent.method, sent.url)]?.(sent);
    if (!reply || reply === "network") throw new TypeError("fetch failed");
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchStandIn);
  return web;
}

// Spotify's error bodies.
export const QUOTA = answer(429, { error: { status: 429, message: "Quota exceeded", reason: "QUOTA_EXCEEDED" } });
export const RATE_LIMITED = answer(429, { error: { status: 429, message: "API rate limit exceeded" } });
export const UNAUTHORISED = answer(401, { error: { status: 401, message: "The access token expired" } });
export const SERVER_ERROR = answer(500, { error: { status: 500, message: "Server error" } });
export const NOT_FOUND = answer(404, { error: { status: 404, message: "Resource not found" } });

// ---------------------------------------------------------------------------
// Timings
// ---------------------------------------------------------------------------

type TimingEvent = { kind: string; ms: number; ok: boolean; detail: string | null };

// The kind, ok and detail of every timing recorded with record_timings on any
// of the given clients, once the after() work has run.
export async function timingsOn(...clients: FakeSupabase[]) {
  await runAfter();
  return clients
    .flatMap((client) => client.callsFor("rpc:record_timings"))
    .flatMap((call) => (call.args[0] as { p_events: TimingEvent[] }).p_events)
    .map(({ kind, ok, detail }) => ({ kind, ok, detail }));
}

// ---------------------------------------------------------------------------
// In-memory tables
// ---------------------------------------------------------------------------

type Operation = "select" | "insert" | "upsert" | "update" | "delete";

export type Table = {
  name: string;
  rows: Row[];
  writes: { operation: Operation; payload: unknown }[];
  failWrites: (error: FakeError | null) => void;
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

// Times are compared as times, whatever their format, as Postgres does.
function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" && ISO_TIME.test(value)) {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return time;
  }
  return value ?? null;
}

function same(a: unknown, b: unknown): boolean {
  const left = comparable(a);
  const right = comparable(b);
  if (typeof left === "object" && left !== null) return JSON.stringify(left) === JSON.stringify(right);
  return left === right;
}

function compare(a: unknown, b: unknown): number {
  const left = comparable(a);
  const right = comparable(b);
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  return (left as number | string) < (right as number | string) ? -1 : 1;
}

let nextId = 1;

// An in-memory table `name` on the given fake client. Selects, inserts,
// upserts (on `onConflict`, or the table's key), updates and deletes work on
// it, with eq, neq, in, is, gt, gte, lt, lte, match, order, limit and range.
// A write that breaks the key fails as Postgres would (23505) and changes
// nothing; empty (null) values count as equal in the key. With `autoId`, an
// inserted row without an id gets one. Selected columns aren't narrowed:
// each row comes back whole (so a row may carry embedded rows, such as a
// group's members). Every call is recorded on the fake as "table:<name>".
export function tableOn(
  supabase: FakeSupabase,
  name: string,
  { key = [], rows = [], autoId = false }: { key?: string[]; rows?: Row[]; autoId?: boolean } = {},
): Table {
  const table: Table = {
    name,
    rows: rows.map((row) => structuredClone(row)),
    writes: [],
    failWrites: (error) => {
      writeError = error;
    },
  };
  let writeError: FakeError | null = null;

  const sameKey = (a: Row, b: Row, columns: string[]) => columns.length > 0 && columns.every((column) => same(a[column], b[column]));
  const clashes = (all: Row[]) => all.some((row, index) => all.some((other, at) => at > index && sameKey(row, other, key)));

  function builder() {
    const tableKey = `table:${name}`;
    let operation: Operation | null = null;
    let payload: unknown = undefined;
    let options: Record<string, unknown> = {};
    let returning = false;
    let single: "single" | "maybeSingle" | null = null;
    let headOnly = false;
    let wantCount = false;
    const filters: ((row: Row) => boolean)[] = [];
    const orders: { column: string; ascending: boolean }[] = [];
    let limit: number | null = null;
    let from = 0;
    const record = (method: string, args: unknown[]) => supabase.calls.push({ key: tableKey, method, args });

    const self: Record<string, unknown> = {};
    const chain = (method: string, effect?: (...args: unknown[]) => void) => {
      self[method] = (...args: unknown[]) => {
        record(method, args);
        effect?.(...args);
        return self;
      };
    };
    chain("select", (_columns, opts) => {
      const selectOptions = (opts as { head?: boolean; count?: string } | undefined) ?? {};
      headOnly = Boolean(selectOptions.head);
      wantCount = Boolean(selectOptions.count);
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
    const column = (row: Row, field: unknown) => row[String(field)];
    chain("eq", (field, value) => filters.push((row) => same(column(row, field), value)));
    chain("neq", (field, value) => filters.push((row) => !same(column(row, field), value)));
    chain("gt", (field, value) => filters.push((row) => compare(column(row, field), value) > 0));
    chain("gte", (field, value) => filters.push((row) => compare(column(row, field), value) >= 0));
    chain("lt", (field, value) => filters.push((row) => compare(column(row, field), value) < 0));
    chain("lte", (field, value) => filters.push((row) => compare(column(row, field), value) <= 0));
    chain("in", (field, values) => filters.push((row) => (values as unknown[]).some((value) => same(column(row, field), value))));
    chain("is", (field, value) => filters.push((row) => (column(row, field) ?? null) === value));
    chain("match", (values) => filters.push((row) => Object.entries(values as Row).every(([field, value]) => same(row[field], value))));
    chain("order", (field, opts) => {
      // Orders on embedded tables don't sort the rows themselves.
      if ((opts as { referencedTable?: string; foreignTable?: string } | undefined)?.referencedTable) return;
      if ((opts as { foreignTable?: string } | undefined)?.foreignTable) return;
      orders.push({ column: String(field), ascending: (opts as { ascending?: boolean } | undefined)?.ascending ?? true });
    });
    chain("limit", (count, opts) => {
      if ((opts as { referencedTable?: string } | undefined)?.referencedTable) return;
      limit = Number(count);
    });
    chain("range", (start, end) => {
      from = Number(start);
      limit = Number(end) - Number(start) + 1;
    });
    for (const method of ["filter", "not", "or", "like", "ilike"]) chain(method);
    chain("single", () => {
      single = "single";
    });
    chain("maybeSingle", () => {
      single = "maybeSingle";
    });

    const shape = (found: Row[]) => {
      const copies = found.map((row) => structuredClone(row));
      if (single === "maybeSingle") {
        if (copies.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows" } };
        return { data: copies[0] ?? null, error: null };
      }
      if (single === "single") {
        if (copies.length !== 1) return { data: null, error: { code: "PGRST116", message: "not one row" } };
        return { data: copies[0], error: null };
      }
      return { data: headOnly ? null : copies, error: null };
    };

    const run = (): { data: unknown; error: unknown; count?: number | null } => {
      const matches = (row: Row) => filters.every((test) => test(row));
      if (operation === null || operation === "select") {
        let found = table.rows.filter(matches);
        for (const order of [...orders].reverse()) {
          found = [...found].sort((a, b) => compare(a[order.column], b[order.column]) * (order.ascending ? 1 : -1));
        }
        const total = found.length;
        found = found.slice(from, limit === null ? undefined : from + limit);
        return { ...shape(found), count: wantCount ? total : null };
      }
      table.writes.push({ operation, payload: structuredClone(payload) });
      if (writeError) return { data: null, error: writeError };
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
        const conflictOn = options.onConflict ? String(options.onConflict).split(",").map((field) => field.trim()) : key;
        for (const original of incoming) {
          const row = { ...original };
          if (autoId && row.id === undefined) row.id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
          const existing = operation === "upsert" ? table.rows.findIndex((stored) => sameKey(row, stored, conflictOn)) : -1;
          if (existing >= 0) {
            if (options.ignoreDuplicates) continue;
            table.rows[existing] = { ...table.rows[existing], ...row };
            affected.push(table.rows[existing]);
          } else {
            table.rows.push(row);
            affected.push(row);
          }
        }
      }
      if (clashes(table.rows)) {
        table.rows = before;
        return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${name}_key"` } };
      }
      return returning ? shape(affected) : { data: null, error: null };
    };

    let result: ReturnType<typeof run> | undefined;
    self.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      result ??= run();
      return Promise.resolve({ count: null, ...result, status: result.error ? 400 : 200 }).then(resolve, reject);
    };
    return self;
  }

  const realFrom = supabase.client.from.bind(supabase.client);
  supabase.client.from = ((called: string) => {
    if (called !== name) return realFrom(called);
    supabase.calls.push({ key: `table:${name}`, method: "from", args: [called] });
    return builder();
  }) as typeof supabase.client.from;
  return table;
}
