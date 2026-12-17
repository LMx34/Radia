// The admin Performance page's figures for suggestions and playlists from
// people's own Spotify, in its "Spotify lookups" panel:
// - load times (p50/p90/p95/p99, samples, failure rate) for "Suggestions"
//   (spotify-suggestions-server) and "Playlists" (spotify-playlists-server);
// - their failures by reason, in the existing "Failures by reason" table
//   (admin_spotify_lookups' actions suggestions and playlists);
// - "Where songs were chosen": picks and Midweek Mix answers by source, with
//   counts and shares (admin_song_choices(p_since));
// - "Saving plays": per day, the job's runs, people, plays saved and
//   failures by reason (admin_spotify_play_syncs(p_since)).
// Empty periods, and a database without the new functions, show "No data".
//
// Rendered as spotify-pages.test.ts does: the real data layer against the
// fake Supabase, the admin check letting everyone in, and every chart
// swapped for a marker carrying its figures.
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

async function render(searchParams: Record<string, string> = { period: "7" }): Promise<string> {
  const stream = await renderToReadableStream(
    createElement(AdminPerformancePage as never, { searchParams: Promise.resolve(searchParams) } as never),
  );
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

// The page's text with its charts' figures.
const everything = (html: string) => `${textOf(html)} ${html.replace(/&quot;/g, '"')}`;

// The text from a heading to the next of the panel's headings (or 600
// characters on).
const HEADINGS = ["Where songs were chosen", "Saving plays", "Failures by reason", "By source", "Searches per day by source"];
function section(text: string, heading: string): string {
  const at = text.indexOf(heading);
  if (at < 0) return "";
  const after = at + heading.length;
  const ends = HEADINGS.filter((other) => other !== heading)
    .map((other) => text.indexOf(other, after))
    .filter((index) => index > after);
  return text.slice(at, Math.min(after + 600, ...ends));
}

const SUGGESTIONS = { kind: "spotify-suggestions-server", samples: 23, failures: 2, p50: 317, p90: 641, p95: 733, p99: 958 };
const PLAYLISTS = { kind: "spotify-playlists-server", samples: 19, failures: 1, p50: 289, p90: 577, p95: 812, p99: 947 };
const none = { p50: null, p90: null, p95: null, p99: null };

// The breakdown by detail for each kind, consistent with the summary.
const BREAKDOWNS: Record<string, unknown[]> = {
  "spotify-suggestions-server": [
    { detail: "user", samples: 23, failures: 0, p50: 317, p90: 641, p95: 733, p99: 958 },
    { detail: "quota", samples: 0, failures: 2, ...none },
  ],
  "spotify-playlists-server": [
    { detail: "user", samples: 19, failures: 0, p50: 289, p90: 577, p95: 812, p99: 947 },
    { detail: "rate-limited", samples: 0, failures: 1, ...none },
  ],
};

const LOOKUPS = [
  { day: "2026-12-04", action: "suggestions", source: "user", outcome: "ok", lookups: 21 },
  { day: "2026-12-04", action: "suggestions", source: "user", outcome: "quota", lookups: 53 },
  { day: "2026-12-05", action: "playlists", source: "user", outcome: "ok", lookups: 17 },
  { day: "2026-12-05", action: "playlists", source: "user", outcome: "rate-limited", lookups: 59 },
];

// Picks: search 6, suggestion 3, playlist 1 (60%, 30%, 10%).
// Answers: search 2, suggestion 1, playlist 1 (50%, 25%, 25%).
const CHOICES = [
  { day: "2026-12-04", kind: "mix", source: "playlist", choices: 1 },
  { day: "2026-12-04", kind: "pick", source: "search", choices: 4 },
  { day: "2026-12-04", kind: "pick", source: "suggestion", choices: 3 },
  { day: "2026-12-05", kind: "mix", source: "search", choices: 2 },
  { day: "2026-12-05", kind: "mix", source: "suggestion", choices: 1 },
  { day: "2026-12-05", kind: "pick", source: "playlist", choices: 1 },
  { day: "2026-12-05", kind: "pick", source: "search", choices: 2 },
];

const SYNCS = [
  { day: "2026-12-04", runs: 24, people: 7, plays_saved: 311, expired: 2, quota: 0, rate_limited: 1, errors: 3 },
  { day: "2026-12-05", runs: 23, people: 6, plays_saved: 287, expired: 0, quota: 4, rate_limited: 0, errors: 0 },
];

// admin_timing_breakdown answers each kind's rows from BREAKDOWNS (nothing
// for the others); every call is still recorded on the fake.
function breakdowns(rows: Record<string, unknown[]>) {
  const supabase = fake();
  const realRpc = supabase.client.rpc.bind(supabase.client);
  supabase.client.rpc = ((name: string, args?: unknown) => {
    if (name !== "admin_timing_breakdown") return realRpc(name, args);
    supabase.calls.push({ key: `rpc:${name}`, method: "rpc", args: [args] });
    const kind = (args as { p_kind?: string } | undefined)?.p_kind ?? "";
    const result = { data: rows[kind] ?? [], error: null, count: null, status: 200 };
    const self: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order", "limit"]) self[method] = () => self;
    self.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject);
    return self;
  }) as typeof supabase.client.rpc;
}

function answerEverything({
  summary = [SUGGESTIONS, PLAYLISTS],
  lookups = LOOKUPS,
  choices = CHOICES,
  syncs = SYNCS,
  byDetail = BREAKDOWNS,
}: { summary?: unknown[]; lookups?: unknown[]; choices?: unknown[]; syncs?: unknown[]; byDetail?: Record<string, unknown[]> } = {}) {
  fake().answer("rpc:admin_timing_summary", { data: summary });
  fake().answer("rpc:admin_timing_daily", { data: [] });
  fake().answer("rpc:admin_spotify_lookups", { data: lookups });
  fake().answer("rpc:admin_song_choices", { data: choices });
  fake().answer("rpc:admin_spotify_play_syncs", { data: syncs });
  breakdowns(byDetail);
}

// The p_since each call of a function was given, as ISO times.
const sinceOf = (name: string) =>
  fake()
    .callsFor(`rpc:${name}`)
    .map((call) => (call.args[0] as { p_since?: string } | undefined)?.p_since)
    .map((since) => (since ? new Date(since).toISOString() : since));

describe("the Spotify lookups panel: suggestions and playlists load times", () => {
  it("shows Suggestions' percentiles, samples and failure rate", async () => {
    answerEverything();
    const text = textOf(await render());
    const panel = text.slice(text.indexOf("Spotify lookups"));
    expect(panel).toContain("Suggestions");
    for (const shown of ["317ms", "641ms", "733ms", "958ms"]) expect(panel, shown).toContain(shown);
    expect(panel).toMatch(/(^|\D)23(\D|$)/);
    // 2 failures of 25.
    expect(panel).toMatch(/(^|[^\d.])8%/);
  });

  it("shows Playlists' percentiles, samples and failure rate", async () => {
    answerEverything();
    const text = textOf(await render());
    const panel = text.slice(text.indexOf("Spotify lookups"));
    expect(panel).toContain("Playlists");
    for (const shown of ["289ms", "577ms", "812ms", "947ms"]) expect(panel, shown).toContain(shown);
    expect(panel).toMatch(/(^|\D)19(\D|$)/);
    // 1 failure of 20.
    expect(panel).toMatch(/(^|[^\d.])5%/);
  });
});

describe("the Spotify lookups panel: failures by reason", () => {
  it("lists the failures of loading suggestions and playlists, named as such, with their reasons", async () => {
    answerEverything();
    const failures = section(textOf(await render()), "Failures by reason");
    expect(failures).toMatch(/Suggestions/);
    expect(failures).toMatch(/Playlists/);
    expect(failures).toMatch(/\b53\b/);
    expect(failures).toMatch(/\b59\b/);
    expect(failures).toMatch(/quota/i);
    expect(failures).toMatch(/rate[ -]?limited/i);
    expect(failures).not.toMatch(/\bSave\b/);
  });
});

describe("the Spotify lookups panel: where songs were chosen", () => {
  it("shows picks and Midweek Mix answers by source, with counts and shares", async () => {
    answerEverything();
    const html = await render();
    const page = everything(html);
    const text = textOf(html);
    const chosen = section(text, "Where songs were chosen");
    expect(chosen, "the section is there").not.toBe("");
    for (const share of ["60%", "30%", "10%", "50%", "25%"]) expect(page, share).toContain(share);
    expect(chosen).toMatch(/search/i);
    expect(chosen).toMatch(/suggestion/i);
    expect(chosen).toMatch(/playlist/i);
  });

  it("asks admin_song_choices for the selected period, from midnight at its start in Brisbane", async () => {
    answerEverything();
    await render({ period: "30" });
    const asked = sinceOf("admin_song_choices");
    expect(asked.length).toBeGreaterThanOrEqual(1);
    expect(new Set(asked)).toEqual(new Set(["2026-11-06T14:00:00.000Z"]));
  });
});

describe("the Spotify lookups panel: saving plays", () => {
  it("shows each day's runs, people, plays saved and failures", async () => {
    answerEverything();
    const html = await render();
    const page = everything(html);
    const saving = section(textOf(html), "Saving plays");
    expect(saving, "the section is there").not.toBe("");
    for (const count of ["311", "287", "24", "23"]) expect(page, count).toMatch(new RegExp(`\\b${count}\\b`));
    expect(page).toMatch(/2026-12-04|4 Dec/);
    expect(page).toMatch(/2026-12-05|5 Dec/);
  });

  it("asks admin_spotify_play_syncs for the selected period", async () => {
    answerEverything();
    await render({ period: "90" });
    const asked = sinceOf("admin_spotify_play_syncs");
    // 90 Brisbane days ending Sunday 6 December start on Tuesday 8 September.
    expect(asked.length).toBeGreaterThanOrEqual(1);
    expect(new Set(asked)).toEqual(new Set(["2026-09-07T14:00:00.000Z"]));
  });
});

describe("the new figures with nothing to show", () => {
  it("say No data for an empty period, never NaN or null", async () => {
    answerEverything({ summary: [], lookups: [], choices: [], syncs: [], byDetail: {} });
    const text = textOf(await render());
    expect(section(text, "Where songs were chosen")).toContain("No data");
    expect(section(text, "Saving plays")).toContain("No data");
    expect(text).not.toMatch(/NaN|null%|undefined|Infinity/);
  });

  it("say No data on a database without the new functions, and the rest of the page still shows", async () => {
    answerEverything();
    const missing = { error: { code: "PGRST202", message: "Could not find the function" } };
    fake().answer("rpc:admin_song_choices", missing);
    fake().answer("rpc:admin_spotify_play_syncs", { error: { code: "42883", message: "function does not exist" } });
    const text = textOf(await render());
    expect(text).toContain("Spotify lookups");
    expect(text).toContain("317ms");
    expect(section(text, "Where songs were chosen")).toContain("No data");
    expect(section(text, "Saving plays")).toContain("No data");
  });
});
