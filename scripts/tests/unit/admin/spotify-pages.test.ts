// The admin pages' Spotify figures: the Overview's "Spotify connected" (the
// number from admin_spotify_connections()), and the Performance page's
// share of song searches that used people's own Spotify over the selected
// period (from admin_spotify_lookups(p_since)).
//
// The pages are rendered with the real data layer against the fake
// Supabase; the admin check lets everyone in, and every chart is swapped for
// a marker showing its title (Recharts needs a browser).
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "../support/fake-supabase";

vi.mock("@/features/admin/access", () => ({
  requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
}));
vi.mock("@/features/admin/charts", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const marker = (name: string) => {
    function ChartMarker(props: Record<string, unknown>) {
      // Everything the chart was given (but functions), so its figures can be found in the markup.
      const given = JSON.stringify(props, (key, value) => (typeof value === "function" || key === "children" ? undefined : value));
      return createElement(
        "div",
        { "data-test-chart": name, "data-test-props": given },
        ["title", "subtitle"].map((key) => (typeof props[key] === "string" ? createElement("span", { key }, props[key] as string) : null)),
      );
    }
    return ChartMarker;
  };
  return Object.fromEntries(
    Object.entries(original).map(([name, value]) => [name, typeof value === "function" && /^[A-Z]/.test(name) ? marker(name) : value]),
  );
});
vi.mock("next/link", () => ({
  default: ({ href, children, scroll, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => {
    void scroll;
    return createElement("a", { href, ...rest }, children);
  },
}));

const { default: AdminOverviewPage } = await import("@/app/admin/page");
const { default: AdminPerformancePage } = await import("@/app/admin/performance/page");

// 8pm on Saturday 5 December UTC is 6am on Sunday 6 December in Brisbane.
const NOW = new Date("2026-12-05T20:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

async function render(page: unknown, searchParams: Record<string, string> = {}): Promise<string> {
  const stream = await renderToReadableStream(createElement(page as never, { searchParams: Promise.resolve(searchParams) } as never));
  await stream.allReady;
  return new Response(stream).text();
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

describe("the Overview's Spotify connected", () => {
  it("shows the number of accounts with a Spotify connection", async () => {
    fake().answer("rpc:admin_spotify_connections", { data: 47 });
    const text = textOf(await render(AdminOverviewPage));
    const at = text.indexOf("Spotify connected");
    expect(at, "the page says Spotify connected").toBeGreaterThanOrEqual(0);
    expect(text.slice(Math.max(0, at - 60), at + 80)).toMatch(/\b47\b/);
    expect(fake().wasCalled("rpc:admin_spotify_connections")).toBe(true);
  });
});

describe("the Performance page's share of searches through people's own Spotify", () => {
  const LOOKUPS = [
    { day: "2026-12-05", action: "search", source: "user", outcome: "ok", lookups: 3 },
    { day: "2026-12-05", action: "search", source: "user", outcome: "expired", lookups: 2 },
    { day: "2026-12-05", action: "search", source: "app", outcome: "ok", lookups: 2 },
    { day: "2026-12-05", action: "search", source: "app", outcome: "error", lookups: 1 },
    { day: "2026-12-05", action: "save", source: "app", outcome: "ok", lookups: 9 },
  ];

  function answerEverything() {
    fake().answer("rpc:admin_timing_summary", { data: [] });
    fake().answer("rpc:admin_timing_daily", { data: [] });
    fake().answer("rpc:admin_timing_breakdown", { data: [] });
    fake().answer("rpc:admin_spotify_lookups", { data: LOOKUPS });
  }

  it("shows the percentage of server searches that used people's own Spotify", async () => {
    answerEverything();
    // Searches: 5 of 8 through people's own Spotify (saves don't count).
    expect(textOf(await render(AdminPerformancePage, { period: "7" }))).toContain("62.5%");
  });

  it("asks admin_spotify_lookups for the selected period, from midnight at its start in Brisbane", async () => {
    answerEverything();
    await render(AdminPerformancePage, { period: "30" });
    const asked = fake()
      .callsFor("rpc:admin_spotify_lookups")
      .map((call) => (call.args[0] as { p_since?: string } | undefined)?.p_since)
      .map((since) => (since ? new Date(since).toISOString() : since));
    // 30 Brisbane days ending Sunday 6 December start on Saturday 7 November.
    expect(asked.length).toBeGreaterThanOrEqual(1);
    expect(new Set(asked)).toEqual(new Set(["2026-11-06T14:00:00.000Z"]));
  });
});

// The breakdown of song-search-server timings by detail, as
// admin_timing_breakdown gives it for that kind (every other kind's
// breakdown is empty). Successful timings carry "user" or "app"; failures
// carry their reason, or no detail if recorded before this feature.
const SERVER_BREAKDOWN = [
  { detail: "user", samples: 8, failures: 0, p50: 410, p90: 820, p95: 930, p99: 990 },
  { detail: "user-expired", samples: 0, failures: 1, p50: null, p90: null, p95: null, p99: null },
  { detail: "user-quota", samples: 0, failures: 1, p50: null, p90: null, p95: null, p99: null },
  { detail: "app", samples: 4, failures: 0, p50: 270, p90: 540, p95: 660, p99: 710 },
  { detail: "app-error", samples: 0, failures: 1, p50: null, p90: null, p95: null, p99: null },
  { detail: null, samples: 0, failures: 1, p50: null, p90: null, p95: null, p99: null },
];

// admin_timing_breakdown answers `rows` for song-search-server and nothing
// for any other kind; every call is still recorded on the fake.
function serverBreakdown(rows: unknown[]) {
  const supabase = fake();
  const realRpc = supabase.client.rpc.bind(supabase.client);
  supabase.client.rpc = ((name: string, args?: unknown) => {
    if (name !== "admin_timing_breakdown") return realRpc(name, args);
    supabase.calls.push({ key: `rpc:${name}`, method: "rpc", args: [args] });
    const kind = (args as { p_kind?: string } | undefined)?.p_kind;
    const result = { data: kind === "song-search-server" ? rows : [], error: null, count: null, status: 200 };
    const self: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order", "limit"]) self[method] = () => self;
    self.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject);
    return self;
  }) as typeof supabase.client.rpc;
}

// The page's markup with its charts' figures, as text.
const everything = (html: string) => `${textOf(html)} ${html.replace(/&quot;/g, '"')}`;

describe("the Performance page's song searches by source", () => {
  function answerTimings(lookups: unknown[] = []) {
    fake().answer("rpc:admin_timing_summary", { data: [] });
    fake().answer("rpc:admin_timing_daily", { data: [] });
    fake().answer("rpc:admin_spotify_lookups", { data: lookups });
    serverBreakdown(SERVER_BREAKDOWN);
  }

  // The text from one source's label to the other's (or 300 characters on).
  function sourceRows(text: string) {
    const user = text.indexOf("Their Spotify");
    const app = text.indexOf("Radia’s keys");
    const segment = (from: number, other: number) => (from < 0 ? "" : text.slice(from, other > from ? other : from + 300));
    return { user: segment(user, app), app: segment(app, user) };
  }

  it("has a By source table with Their Spotify and Radia’s keys", async () => {
    answerTimings();
    const text = textOf(await render(AdminPerformancePage, { period: "7" }));
    expect(text).toContain("By source");
    const at = text.indexOf("By source");
    expect(text.slice(at)).toContain("Their Spotify");
    expect(text.slice(at)).toContain("Radia’s keys");
  });

  it("gives each source its percentiles from successful searches and its count of them", async () => {
    answerTimings();
    const rows = sourceRows(textOf(await render(AdminPerformancePage, { period: "7" })));
    for (const ms of ["410ms", "820ms", "930ms", "990ms"]) expect(rows.user, ms).toContain(ms);
    for (const ms of ["270ms", "540ms", "660ms", "710ms"]) expect(rows.app, ms).toContain(ms);
    expect(rows.user).toMatch(/(^|\D)8(\D|$)/);
    expect(rows.app).toMatch(/(^|\D)4(\D|$)/);
  });

  it("gives each source's failure rate from its failed details, whatever the reason (no detail counting as Radia’s keys)", async () => {
    answerTimings();
    const rows = sourceRows(textOf(await render(AdminPerformancePage, { period: "7" })));
    // Their Spotify: 2 failures (expired, quota) of 10. Radia's keys: 2 (error, no detail) of 6.
    expect(rows.user).toContain("20%");
    expect(rows.app).toContain("33.3%");
  });

  it("asks for the song-search-server breakdown", async () => {
    answerTimings();
    await render(AdminPerformancePage, { period: "7" });
    const kinds = fake()
      .callsFor("rpc:admin_timing_breakdown")
      .map((call) => (call.args[0] as { p_kind?: string } | undefined)?.p_kind);
    expect(kinds).toContain("song-search-server");
  });
});

describe("the Performance page's Spotify lookups per day", () => {
  // Two days: searches through each source, and failures of searches and saves.
  const LOOKUPS = [
    { day: "2026-12-04", action: "search", source: "user", outcome: "ok", lookups: 113 },
    { day: "2026-12-04", action: "search", source: "app", outcome: "ok", lookups: 129 },
    { day: "2026-12-04", action: "search", source: "user", outcome: "expired", lookups: 37 },
    { day: "2026-12-05", action: "search", source: "user", outcome: "ok", lookups: 117 },
    { day: "2026-12-05", action: "search", source: "app", outcome: "ok", lookups: 131 },
    { day: "2026-12-05", action: "search", source: "app", outcome: "quota", lookups: 43 },
    { day: "2026-12-05", action: "save", source: "app", outcome: "rate-limited", lookups: 41 },
  ];

  function answerEverything(lookups: unknown[]) {
    fake().answer("rpc:admin_timing_summary", { data: [] });
    fake().answer("rpc:admin_timing_daily", { data: [] });
    fake().answer("rpc:admin_spotify_lookups", { data: lookups });
    serverBreakdown([]);
  }

  it("shows each day's searches through people's own Spotify and through Radia's keys", async () => {
    answerEverything(LOOKUPS);
    const page = everything(await render(AdminPerformancePage, { period: "7" }));
    // 4 Dec: 150 through their Spotify (113 + 37) and 129 through Radia's keys
    // (53.8%); 5 Dec: 117 and 174 (131 + 43) (40.2%). As counts or as shares.
    const day4 = /\b150\b/.test(page) && /\b129\b/.test(page);
    const day4Share = page.includes("53.8%");
    const day5 = /\b117\b/.test(page) && /\b174\b/.test(page);
    const day5Share = page.includes("40.2%");
    expect({ day4: day4 || day4Share, day5: day5 || day5Share }).toEqual({ day4: true, day5: true });
    expect(page).toMatch(/2026-12-04|4 Dec/);
    expect(page).toMatch(/2026-12-05|5 Dec/);
  });

  it("shows failures by reason per day, for searches and saves", async () => {
    answerEverything(LOOKUPS);
    const page = everything(await render(AdminPerformancePage, { period: "7" }));
    expect(page).toMatch(/expired/i);
    expect(page).toMatch(/quota/i);
    expect(page).toMatch(/rate[ -]?limited/i);
    for (const count of ["37", "43", "41"]) expect(page, count).toMatch(new RegExp(`\\b${count}\\b`));
    expect(page).toMatch(/save/i);
  });

  it("says No data in the new sections for an empty period, never NaN or null", async () => {
    answerEverything([]);
    const text = textOf(await render(AdminPerformancePage, { period: "7" }));
    const at = text.indexOf("By source");
    expect(at, "the By source section is there").toBeGreaterThanOrEqual(0);
    expect(text.slice(at, at + 400)).toContain("No data");
    expect(text).not.toMatch(/NaN|null%|undefined|Infinity/);
    expect(text).not.toContain("62.5%");
  });
});
