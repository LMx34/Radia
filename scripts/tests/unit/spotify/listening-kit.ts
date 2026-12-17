// Shared parts for the tests of song suggestions and playlists from a
// person's own Spotify (src/features/spotify/listening-server.ts and its
// routes): a stand-in for the Spotify Web API addresses they use, Spotify's
// answers in the shape it gives them, connections for several people (each
// with their own access token, so a reply can be chosen by whose token asked),
// and small in-memory tables, so the tests check what ends up stored rather
// than the exact shape of each query.
import { vi } from "vitest";
import { sealToken } from "@/features/spotify/crypto";
import { fake, type FakeError } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { TOKEN_KEY, type Row } from "./kit";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// The Spotify Web API
// ---------------------------------------------------------------------------

export const TOKEN_URL = "https://accounts.spotify.com/api/token";
export const API = "https://api.spotify.com";

export type ApiRequest = { url: URL; method: string; authorization: string | null; token: string | null };

// A status and a JSON body, or a network failure.
export type ApiReply = { status: number; body?: unknown } | "network";

export type Address = "token" | "recent" | "playlists" | "playlist" | "items" | "other";

// Which of the addresses a request is for.
export function addressOf(url: URL): Address {
  if (url.origin + url.pathname === TOKEN_URL) return "token";
  if (url.origin !== API) return "other";
  if (url.pathname === "/v1/me/player/recently-played") return "recent";
  if (url.pathname === "/v1/me/playlists") return "playlists";
  if (/^\/v1\/playlists\/[^/]+$/.test(url.pathname)) return "playlist";
  if (/^\/v1\/playlists\/[^/]+\/items$/.test(url.pathname)) return "items";
  return "other";
}

export type SpotifyApi = {
  sent: ApiRequest[];
  // The requests for one address.
  to: (address: Address) => ApiRequest[];
  // Requests made to Spotify's Web API (not the token endpoint).
  apiCalls: () => ApiRequest[];
  // How each address answers. Anything not given fails as a network error would.
  reply: Partial<Record<Address, (request: ApiRequest) => ApiReply>>;
};

export const reply = (status: number, body?: unknown): ApiReply => ({ status, body });

// Replaces the global fetch with a stand-in for Spotify's addresses. The
// token endpoint refreshes successfully unless told otherwise.
export function fakeSpotifyApi(): SpotifyApi {
  const api: SpotifyApi = {
    sent: [],
    to: (address) => api.sent.filter((request) => addressOf(request.url) === address),
    apiCalls: () => api.sent.filter((request) => request.url.origin === API),
    reply: {
      token: () =>
        reply(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", expires_in: 3600 }),
    },
  };
  const fetchStandIn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : null;
    const sent: ApiRequest = { url: new URL(request.url), method: request.method, authorization, token };
    api.sent.push(sent);
    const answer = api.reply[addressOf(sent.url)]?.(sent);
    if (!answer || answer === "network") throw new TypeError("fetch failed");
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchStandIn);
  return api;
}

// Spotify's error bodies.
export const QUOTA = reply(429, { error: { status: 429, message: "Quota exceeded", reason: "QUOTA_EXCEEDED" } });
export const RATE_LIMITED = reply(429, { error: { status: 429, message: "API rate limit exceeded" } });
export const UNAUTHORISED = reply(401, { error: { status: 401, message: "The access token expired" } });
export const SERVER_ERROR = reply(500, { error: { status: 500, message: "Server error" } });
export const NOT_FOUND = reply(404, { error: { status: 404, message: "Resource not found" } });

// ---------------------------------------------------------------------------
// Spotify's objects
// ---------------------------------------------------------------------------

// A song as Spotify's Web API gives it (one cover image, so its small cover
// is that image).
export function spotifyTrack(id: string, changes: Record<string, unknown> = {}) {
  return {
    type: "track",
    id,
    name: `Song ${id}`,
    artists: [{ name: `Artist ${id}` }, { name: "Guest" }],
    album: { name: `Album ${id}`, images: [{ url: `https://i.scdn.co/image/${id}`, width: 300, height: 300 }] },
    external_urls: { spotify: `https://open.spotify.com/track/${id}` },
    duration_ms: 200_000,
    external_ids: { isrc: `ISRC${id}` },
    explicit: false,
    is_local: false,
    ...changes,
  };
}

// The same song as Radia's search results give it.
export function summaryOf(id: string, changes: Record<string, unknown> = {}) {
  return {
    id,
    title: `Song ${id}`,
    artists: `Artist ${id}, Guest`,
    album: `Album ${id}`,
    coverSmallUrl: `https://i.scdn.co/image/${id}`,
    explicit: false,
    ...changes,
  };
}

// A podcast episode, which isn't a song.
export function spotifyEpisode(id: string) {
  return {
    type: "episode",
    id,
    name: `Episode ${id}`,
    show: { name: "A podcast" },
    images: [{ url: `https://i.scdn.co/image/${id}`, width: 300, height: 300 }],
    external_urls: { spotify: `https://open.spotify.com/episode/${id}` },
    duration_ms: 1_800_000,
    explicit: false,
    is_local: false,
  };
}

// A local file (on the person's own device), which Spotify gives no ID for.
export function localFile(name: string) {
  return {
    type: "track",
    id: null,
    uri: `spotify:local:Someone:Somewhere:${encodeURIComponent(name)}:180`,
    name,
    artists: [{ name: "Someone" }],
    album: { name: "Somewhere", images: [] },
    external_urls: {},
    duration_ms: 180_000,
    explicit: false,
    is_local: true,
  };
}

// The recently-played answer: each item is a song and when it was played.
export function recentlyPlayed(items: { track: unknown; playedAt: string }[]) {
  return reply(200, {
    items: items.map(({ track, playedAt }) => ({ track, played_at: playedAt, context: null })),
    next: null,
    cursors: null,
    limit: 50,
    href: `${API}/v1/me/player/recently-played?limit=50`,
  });
}

// A playlist as /v1/me/playlists lists it. Its number of songs is given both
// as Spotify's older `tracks.total` and its newer `items.total`.
export function spotifyPlaylist(
  id: string,
  { name = `Playlist ${id}`, owner = "ben-on-spotify", songs = 12, images }: { name?: string; owner?: string; songs?: number; images?: unknown } = {},
) {
  return {
    id,
    name,
    type: "playlist",
    collaborative: false,
    public: false,
    owner: { id: owner, display_name: owner === "spotify" ? "Spotify" : "Ben" },
    images: images === undefined ? [{ url: `https://image-cdn.spotify.test/${id}`, width: 300, height: 300 }] : images,
    tracks: { href: `${API}/v1/playlists/${id}/tracks`, total: songs },
    items: { href: `${API}/v1/playlists/${id}/items`, total: songs },
    external_urls: { spotify: `https://open.spotify.com/playlist/${id}` },
  };
}

// A page of Spotify's paging object.
export function page(items: unknown[], { offset = 0, limit, total }: { offset?: number; limit: number; total: number }) {
  const more = offset + limit < total;
  return reply(200, {
    items,
    offset,
    limit,
    total,
    next: more ? `${API}/next?offset=${offset + limit}&limit=${limit}` : null,
    previous: offset > 0 ? `${API}/previous?offset=${Math.max(0, offset - limit)}&limit=${limit}` : null,
  });
}

// An entry of a playlist's song list: the song is given both as Spotify's
// older `track` and its newer `item`.
export function playlistEntry(track: unknown) {
  return { added_at: "2026-12-01T00:00:00Z", is_local: Boolean((track as { is_local?: boolean } | null)?.is_local), track, item: track };
}

// ---------------------------------------------------------------------------
// People and their connections
// ---------------------------------------------------------------------------

// The access token stored for a person (each person has their own).
export const tokenFor = (userId: string) => `ACCESS-${userId.slice(0, 8)}`;

export const ALL_SCOPES = [
  "user-read-recently-played",
  "user-top-read",
  "user-read-currently-playing",
  "user-library-read",
  "playlist-modify-private",
  "playlist-modify-public",
  "playlist-read-private",
];

// The six permissions Radia asked for before playlists.
export const OLD_SCOPES = ALL_SCOPES.filter((scope) => scope !== "playlist-read-private");

// A stored connection with a token that has `left` milliseconds to run.
export function connectionRow(userId: string, now: number, { left = 30 * MINUTE, scopes = ALL_SCOPES }: { left?: number; scopes?: string[] } = {}): Row {
  return {
    user_id: userId,
    spotify_user_id: `spotify-${userId.slice(0, 8)}`,
    spotify_display_name: "Someone on Spotify",
    scopes,
    access_token: sealToken(tokenFor(userId), TOKEN_KEY),
    refresh_token: sealToken(`REFRESH-${userId.slice(0, 8)}`, TOKEN_KEY),
    access_expires_at: new Date(now + left).toISOString(),
    authorised_at: new Date(now - 30 * DAY).toISOString(),
    updated_at: new Date(now - HOUR).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Timings
// ---------------------------------------------------------------------------

type TimingEvent = { kind: string; ms: number; ok: boolean; detail: string | null };

// The kind, ok and detail of every timing recorded with record_timings, once
// the after() work has run.
export async function timingsRecorded() {
  await runAfter();
  return fake()
    .callsFor("rpc:record_timings")
    .flatMap((call) => (call.args[0] as { p_events: TimingEvent[] }).p_events)
    .map(({ kind, ok, detail }) => ({ kind, ok, detail }));
}

// ---------------------------------------------------------------------------
// In-memory tables
// ---------------------------------------------------------------------------

type Operation = "select" | "insert" | "upsert" | "update" | "delete";

export type MemoryTable = {
  name: string;
  rows: Row[];
  // Every write the code made: the operation and what it sent.
  writes: { operation: Operation; payload: unknown }[];
  // Makes every write fail with this error (null to stop).
  failWrites: (error: FakeError | null) => void;
  // Makes every read fail with this error (null to stop).
  failReads: (error: FakeError | null) => void;
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

// Times are compared as times, whatever their format ("…Z", "….000Z",
// "…+00:00"), as Postgres does for timestamptz.
function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" && ISO_TIME.test(value)) {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return time;
  }
  return value;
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
  if (left === null || left === undefined) return -1;
  if (right === null || right === undefined) return 1;
  return (left as number | string) < (right as number | string) ? -1 : 1;
}

let nextId = 1;

// Swaps in an in-memory table for `name` on the fake Supabase (both clients).
// Selects, inserts, upserts (on `onConflict`, or the table's key), updates and
// deletes work on it, with the usual filters, order, limit and range; a
// write that breaks the key, or one of the `unique` column lists, fails as
// Postgres would (23505) and changes nothing. With `autoId`, a row inserted
// without an id gets one. Every call is still recorded on the fake as
// "table:<name>".
export function memoryTable(
  name: string,
  { key = [], unique = [], rows = [], autoId = false }: { key?: string[]; unique?: string[][]; rows?: Row[]; autoId?: boolean } = {},
): MemoryTable {
  const supabase = fake();
  const table: MemoryTable = {
    name,
    rows: rows.map((row) => ({ ...row })),
    writes: [],
    failWrites: (error) => {
      writeError = error;
    },
    failReads: (error) => {
      readError = error;
    },
  };
  let writeError: FakeError | null = null;
  let readError: FakeError | null = null;

  // As a unique constraint in Postgres: rows clash only when every key column
  // has a value (nulls never clash). Each list in `unique` is checked too.
  const sameKey = (a: Row, b: Row, columns: string[]) =>
    columns.length > 0 &&
    columns.every((column) => a[column] !== null && a[column] !== undefined && same(a[column], b[column]));
  const clashes = (all: Row[]) =>
    [key, ...unique].some((columns) => all.some((row, index) => all.some((other, at) => at > index && sameKey(row, other, columns))));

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
    const orders: { column: string; ascending: boolean; nullsFirst?: boolean }[] = [];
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
    const column = (row: Row, name: unknown) => row[String(name)];
    chain("eq", (name, value) => filters.push((row) => same(column(row, name), value)));
    chain("neq", (name, value) => filters.push((row) => !same(column(row, name), value)));
    chain("gt", (name, value) => filters.push((row) => compare(column(row, name), value) > 0));
    chain("gte", (name, value) => filters.push((row) => compare(column(row, name), value) >= 0));
    chain("lt", (name, value) => filters.push((row) => compare(column(row, name), value) < 0));
    chain("lte", (name, value) => filters.push((row) => compare(column(row, name), value) <= 0));
    chain("in", (name, values) => filters.push((row) => (values as unknown[]).some((value) => same(column(row, name), value))));
    chain("is", (name, value) => filters.push((row) => (column(row, name) ?? null) === value));
    chain("match", (values) =>
      filters.push((row) => Object.entries(values as Row).every(([name, value]) => same(row[name], value))),
    );
    chain("order", (name, opts) => orders.push({ column: String(name), ascending: (opts as { ascending?: boolean } | undefined)?.ascending ?? true }));
    chain("limit", (count) => {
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
        if (readError) return { data: null, error: readError };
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
        const conflictOn = options.onConflict
          ? String(options.onConflict).split(",").map((name) => name.trim())
          : key;
        for (const original of incoming) {
          const row = { ...original };
          if (autoId && row.id === undefined) row.id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
          const existing =
            operation === "upsert" ? table.rows.findIndex((stored) => sameKey(row, stored, conflictOn)) : -1;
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
        return {
          data: null,
          error: { code: "23505", message: `duplicate key value violates unique constraint "${name}_pkey"` },
        };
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

// Every value in a stored row, as text, for checking what was recorded
// without depending on column names the spec leaves open.
export function valuesOf(row: Row): unknown[] {
  return Object.values(row);
}
