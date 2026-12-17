// The admin Performance page's figures for saving weeks to Spotify, in its
// "Spotify lookups" panel:
// - load times (p50/p90/p95/p99, samples, failure rate) for "Saving to
//   Spotify" (the spotify-save-week-server timings);
// - its failures by reason, in the existing "Failures by reason" table
//   (admin_spotify_lookups' action save-week);
// - "Saved weeks": per week, playlists made and updated from the Feed and
//   from groups, and the completion rate (savers of connected, one decimal
//   place, or "–" when connected is null or 0), from
//   admin_spotify_week_saves(p_since).
// Empty periods, and a database without the new function, show "No data".
//
// Rendered as listening-page.test.ts does: the real data layer against the
// fake Supabase, the admin check letting everyone in, and every chart
// swapped for a marker carrying its figures.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpotifyLookupRow } from "@/features/admin/spotify";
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

async function render(searchParams: Record<string, string> = { period: "30" }): Promise<string> {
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
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

// The text from a heading to the next of the panel's headings (or 1500
// characters on).
const HEADINGS = [
  "Saved weeks",
  "Where songs were chosen",
  "Saving plays",
  "Failures by reason",
  "By source",
  "Searches per day by source",
  "Suggestions and playlists",
];
function section(text: string, heading: string): string {
  const at = text.indexOf(heading);
  if (at < 0) return "";
  const after = at + heading.length;
  const ends = HEADINGS.filter((other) => other !== heading)
    .map((other) => text.indexOf(other, after))
    .filter((index) => index > after);
  return text.slice(at, Math.min(after + 1500, ...ends));
}

const SAVE_WEEK = { kind: "spotify-save-week-server", samples: 18, failures: 2, p50: 612, p90: 734, p95: 856, p99: 979 };
const none = { p50: null, p90: null, p95: null, p99: null };
const BREAKDOWNS: Record<string, unknown[]> = {
  "spotify-save-week-server": [
    { detail: "user", samples: 18, failures: 0, p50: 612, p90: 734, p95: 856, p99: 979 },
    { detail: "quota", samples: 0, failures: 2, ...none },
  ],
};

// The data layer's rows for the save-week action, as admin_spotify_lookups
// gives them.
const SAVE_WEEK_LOOKUPS: SpotifyLookupRow[] = [
  { day: "2026-12-04", action: "save-week", source: "user", outcome: "ok", lookups: 16 },
  { day: "2026-12-04", action: "save-week", source: "user", outcome: "quota", lookups: 47 },
  { day: "2026-12-05", action: "save-week", source: "user", outcome: "expired", lookups: 53 },
];

// One row per week, as admin_spotify_week_saves gives them.
const WEEKS = [
  // 15 November: 6 of 16 connected saved (37.5%).
  { reveal_at: "2026-11-15T03:00:00+00:00", feed_created: 41, feed_updated: 93, group_created: 27, group_updated: 58, savers: 6, connected: 16 },
  // 22 November: 2 of 3 (66.7%).
  { reveal_at: "2026-11-22T03:00:00+00:00", feed_created: 31, feed_updated: 17, group_created: 71, group_updated: 0, savers: 2, connected: 3 },
  // 29 November: no job runs that week.
  { reveal_at: "2026-11-29T03:00:00+00:00", feed_created: 1, feed_updated: 0, group_created: 0, group_updated: 0, savers: 1, connected: null },
];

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
  summary = [SAVE_WEEK],
  lookups = SAVE_WEEK_LOOKUPS as unknown[],
  weeks = WEEKS as unknown[],
  byDetail = BREAKDOWNS,
}: { summary?: unknown[]; lookups?: unknown[]; weeks?: unknown[]; byDetail?: Record<string, unknown[]> } = {}) {
  fake().answer("rpc:admin_timing_summary", { data: summary });
  fake().answer("rpc:admin_timing_daily", { data: [] });
  fake().answer("rpc:admin_spotify_lookups", { data: lookups });
  fake().answer("rpc:admin_song_choices", { data: [] });
  fake().answer("rpc:admin_spotify_play_syncs", { data: [] });
  fake().answer("rpc:admin_spotify_week_saves", { data: weeks });
  breakdowns(byDetail);
}

const panelOf = (text: string) => {
  const at = text.indexOf("Spotify lookups");
  return at < 0 ? "" : text.slice(at);
};

describe("the Spotify lookups panel: saving to Spotify's load times", () => {
  it("shows Saving to Spotify's percentiles, samples and failure rate", async () => {
    answerEverything();
    const panel = panelOf(textOf(await render()));
    expect(panel).toContain("Saving to Spotify");
    for (const shown of ["612ms", "734ms", "856ms", "979ms"]) expect(panel, shown).toContain(shown);
    expect(panel).toMatch(/(^|\D)18(\D|$)/);
    // 2 failures of 20.
    expect(panel).toMatch(/(^|[^\d.])10%/);
  });
});

describe("the Spotify lookups panel: failures by reason", () => {
  it("lists the failures of saving to Spotify, named as such, with their reasons and counts", async () => {
    answerEverything();
    const failures = section(textOf(await render()), "Failures by reason");
    expect(failures).toContain("Saving to Spotify");
    expect(failures).toMatch(/\b47\b/);
    expect(failures).toMatch(/\b53\b/);
    expect(failures).toMatch(/quota/i);
    expect(failures).toMatch(/expired/i);
    // A successful save is never a failure.
    expect(failures).not.toMatch(/\b16\b/);
  });
});

describe("the Spotify lookups panel: saved weeks", () => {
  it("shows each week's playlists made and updated from the Feed and from groups", async () => {
    answerEverything();
    const saved = section(textOf(await render()), "Saved weeks");
    expect(saved, "the section is there").not.toBe("");
    for (const count of ["41", "93", "27", "58", "31", "17", "71"]) expect(saved, count).toMatch(new RegExp(`\\b${count}\\b`));
    expect(saved).toMatch(/15 Nov|2026-11-15/);
    expect(saved).toMatch(/22 Nov|2026-11-22/);
    expect(saved).toMatch(/29 Nov|2026-11-29/);
  });

  it("shows each week's completion rate to one decimal place, and – when there's no connected count", async () => {
    answerEverything();
    const saved = section(textOf(await render()), "Saved weeks");
    expect(saved).toContain("37.5%");
    expect(saved).toContain("66.7%");
    expect(saved).toContain("–");
    expect(saved).not.toMatch(/NaN|null|undefined|Infinity/);
  });

  it("shows – for a week whose connected count is 0", async () => {
    answerEverything({
      weeks: [{ reveal_at: "2026-11-22T03:00:00+00:00", feed_created: 2, feed_updated: 0, group_created: 0, group_updated: 0, savers: 0, connected: 0 }],
    });
    const saved = section(textOf(await render()), "Saved weeks");
    expect(saved).toContain("–");
    expect(saved).not.toMatch(/NaN|Infinity|\d%/);
  });

  it("asks admin_spotify_week_saves for the selected period, from midnight at its start in Brisbane", async () => {
    answerEverything();
    await render({ period: "30" });
    const asked = fake()
      .callsFor("rpc:admin_spotify_week_saves")
      .map((call) => (call.args[0] as { p_since?: string } | undefined)?.p_since)
      .map((since) => (since ? new Date(since).toISOString() : since));
    expect(asked.length).toBeGreaterThanOrEqual(1);
    expect(new Set(asked)).toEqual(new Set(["2026-11-06T14:00:00.000Z"]));
  });
});

describe("the saved weeks with nothing to show", () => {
  it("say No data for an empty period", async () => {
    answerEverything({ summary: [], lookups: [], weeks: [], byDetail: {} });
    const text = textOf(await render());
    expect(section(text, "Saved weeks")).toContain("No data");
    expect(text).not.toMatch(/NaN|null%|undefined|Infinity/);
  });

  it("say No data on a database without admin_spotify_week_saves, and the rest of the page still shows", async () => {
    answerEverything();
    fake().answer("rpc:admin_spotify_week_saves", { error: { code: "PGRST202", message: "Could not find the function" } });
    const text = textOf(await render());
    expect(text).toContain("Spotify lookups");
    expect(panelOf(text)).toContain("Saving to Spotify");
    expect(section(text, "Saved weeks")).toContain("No data");
  });

  it("say No data when the function is missing in Postgres's own words (42883)", async () => {
    answerEverything();
    fake().answer("rpc:admin_spotify_week_saves", { error: { code: "42883", message: "function does not exist" } });
    const text = textOf(await render());
    expect(text).toContain("Spotify lookups");
    expect(section(text, "Saved weeks")).toContain("No data");
  });
});
