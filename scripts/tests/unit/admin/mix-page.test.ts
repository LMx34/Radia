// The admin centre's Midweek Mix page (src/app/admin/mix/page.tsx), for admins
// only (requireAdmin):
// - a dropdown in the header: "All prompts" (the default), then one option per
//   opened prompt, newest first, labelled "Tue 15 Dec · <prompt>", its value
//   the prompt's id (?prompt=<id>); an unknown, missing or repeated value
//   means "All prompts";
// - KPI cards for the chosen prompt (or, with "All prompts", the latest one),
//   with the change against the prompt before it, and with "All prompts" a
//   small trend across prompts, oldest first;
// - column charts (ColumnChart): submission rate per prompt (the chosen one
//   highlighted, the rest dimmed), open vs completion per tracked prompt, and
//   answers by day; with one prompt chosen, an hour-by-hour line of people
//   who've opened and answered so far (admin_mix_timeline);
// - a per-prompt table, "–" for untracked figures and "partly tracked" for a
//   prompt that was open when tracking started;
// - the empty and error states;
// - and visiting it records nothing (no visit, no mix open, view, listen or
//   Spotify open).
//
// loadMixPrompts and loadMixTimeline are swapped for stand-ins giving set
// figures, the admin check lets everyone in, and every chart in
// src/features/admin/charts.tsx is swapped for a marker showing what it was
// given (Recharts needs a browser).
import { createElement, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MixPromptFigures } from "@/features/admin/mix";
import { Sparkline } from "@/features/admin/ui";
import { fake } from "../support/fake-supabase";

const loadMixPrompts = vi.hoisted(() => vi.fn());
const loadMixTimeline = vi.hoisted(() => vi.fn());
const requireAdmin = vi.hoisted(() => vi.fn());
const recorders = vi.hoisted(() => ({ recordMixOpen: vi.fn(), recordMixListen: vi.fn(), recordMixSpotifyOpen: vi.fn() }));

vi.mock("@/features/admin/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/admin/data")>()),
  loadMixPrompts,
  loadMixTimeline,
}));
vi.mock("@/features/admin/access", () => ({ requireAdmin }));
vi.mock("@/features/analytics/mix-events", () => recorders);
// Every chart becomes a marker with its name and its props (as JSON).
vi.mock("@/features/admin/charts", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const { createElement: make } = await import("react");
  return Object.fromEntries(
    Object.entries(original).map(([name, value]) => [
      name,
      typeof value === "function"
        ? (props: Record<string, unknown>) => make("div", { "data-test-chart": name, "data-test-props": JSON.stringify(props) })
        : value,
    ]),
  );
});
vi.mock("next/link", async () => {
  const { createElement: make } = await import("react");
  return {
    default: ({ href, children, scroll, prefetch, ...rest }: { href: string; children: ReactNode; scroll?: boolean; prefetch?: boolean }) => {
      void scroll;
      void prefetch;
      return make("a", { href, ...rest }, children);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { Redirect } = await import("../support/next");
  return {
    useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
    usePathname: () => "/admin/mix",
    useSearchParams: () => new URLSearchParams(),
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    notFound: () => {
      throw new Error("notFound");
    },
  };
});

const { default: AdminMixPage } = await import("@/app/admin/mix/page");

// --- The figures ---------------------------------------------------------------------

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const P3 = "33333333-3333-4333-8333-333333333333";
const P4 = "44444444-4444-4444-8444-444444444444";

// Brisbane's Tuesday 00:00 to Friday 23:59:59 for a Tuesday.
function times(opensOn: string) {
  const opens = Date.parse(`${opensOn}T00:00:00+10:00`);
  return { opensAt: new Date(opens).toISOString(), closesAt: new Date(opens + 4 * 86_400_000 - 1000).toISOString() };
}

const prompt = (id: string, opensOn: string, text: string, changes: Partial<MixPromptFigures>): MixPromptFigures => ({
  id,
  opensOn,
  prompt: text,
  ...times(opensOn),
  tracking: "full",
  eligible: 0,
  answers: 0,
  opened: 0,
  viewersWhoOpened: 0,
  views: 0,
  listens: 0,
  comments: 0,
  commenters: 0,
  spotifyOpens: 0,
  answersByDay: [0, 0, 0, 0],
  answersFinal6h: 0,
  avgViewsPerAnswer: null,
  avgReachPercent: null,
  ...changes,
});

// Oldest first, as loadMixPrompts gives them. P1 closed before tracking
// began; P2 was open when it began; P3 and P4 were fully tracked.
// Rates: P1 25% submission; P2 40% / 48% open / 83% completion / 50% viewed;
// P3 50% / 67% / 75% / 70%; P4 25% / 50% / 50% / 25%.
const PROMPTS: MixPromptFigures[] = [
  prompt(P1, "2026-11-24", "Your first concert", {
    tracking: "none",
    eligible: 20,
    answers: 5,
    opened: null,
    viewersWhoOpened: null,
    views: 8,
    listens: null,
    comments: 3,
    commenters: 2,
    spotifyOpens: null,
    answersByDay: [2, 2, 1, 0],
    answersFinal6h: 0,
    avgViewsPerAnswer: 1.6,
    avgReachPercent: 40,
  }),
  prompt(P2, "2026-12-01", "A song for a rainy Sunday", {
    tracking: "partial",
    eligible: 25,
    answers: 10,
    opened: 12,
    viewersWhoOpened: 6,
    views: 15,
    listens: 4,
    comments: 6,
    commenters: 4,
    spotifyOpens: 2,
    answersByDay: [4, 3, 2, 1],
    answersFinal6h: 1,
    avgViewsPerAnswer: 1.5,
    avgReachPercent: 55,
  }),
  prompt(P3, "2026-12-08", "Your summer anthem", {
    eligible: 30,
    answers: 15,
    opened: 20,
    viewersWhoOpened: 14,
    views: 33,
    listens: 11,
    comments: 9,
    commenters: 6,
    spotifyOpens: 7,
    answersByDay: [6, 4, 3, 2],
    answersFinal6h: 2,
    avgViewsPerAnswer: 2.2,
    avgReachPercent: 58.33,
  }),
  prompt(P4, "2026-12-15", "A song for a long drive", {
    eligible: 32,
    answers: 8,
    opened: 16,
    viewersWhoOpened: 4,
    views: 12,
    listens: 9,
    comments: 6,
    commenters: 3,
    spotifyOpens: 3,
    answersByDay: [3, 2, 1, 2],
    answersFinal6h: 1,
    avgViewsPerAnswer: 1.5,
    avgReachPercent: 25,
  }),
];

// P3's open period, hour by hour (shortened to five hours here): opens
// 1, 2, 3, 0, 4 and answers 0, 1, 0, 3, 1, so so far 1, 3, 6, 6, 10 opened
// and 0, 1, 1, 4, 5 answered.
const TIMELINE = [
  { hour: "2026-12-07T14:00:00.000Z", opens: 1, answers: 0 },
  { hour: "2026-12-07T15:00:00.000Z", opens: 2, answers: 1 },
  { hour: "2026-12-07T16:00:00.000Z", opens: 3, answers: 0 },
  { hour: "2026-12-07T17:00:00.000Z", opens: 0, answers: 3 },
  { hour: "2026-12-07T18:00:00.000Z", opens: 4, answers: 1 },
];
const OPENED_SO_FAR = [1, 3, 6, 6, 10];
const ANSWERED_SO_FAR = [0, 1, 1, 4, 5];

// Saturday 19 December 2026: every prompt has closed.
const SATURDAY = Date.parse("2026-12-19T10:00:00+10:00");
// Wednesday 16 December 2026: P4 is still open.
const WEDNESDAY = Date.parse("2026-12-16T12:00:00+10:00");

// --- Rendering and reading the page ------------------------------------------------------

async function renderPage(search: Record<string, string | string[]> = {}): Promise<string> {
  const searchParams = Promise.resolve(search);
  const stream = await renderToReadableStream(createElement(AdminMixPage as never, { searchParams } as never), {
    onError: () => {},
  });
  await stream.allReady;
  return new Response(stream).text();
}

const decode = (text: string) =>
  text
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const textOf = (html: string) =>
  decode(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, " "))
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .trim();

// Every <section> in the markup, outermost first, with its whole markup.
function sections(markup: string): string[] {
  const found: string[] = [];
  const opening = /<section[\s>]/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const tags = /<(\/?)section[\s>]/g;
    tags.lastIndex = match.index;
    let depth = 0;
    for (let tag = tags.exec(markup); tag; tag = tags.exec(markup)) {
      depth += tag[1] === "/" ? -1 : 1;
      if (depth === 0) {
        found.push(markup.slice(match.index, tag.index + "</section>".length));
        break;
      }
    }
  }
  return found;
}

// The KPI card (KpiCard) whose label starts with `label`.
function card(markup: string, label: RegExp): string {
  const cards = sections(markup).filter((section) => /^<section[^>]*class="[^"]*min-h-\[168px\]/.test(section));
  const found = cards.filter((section) => label.test(textOf(section.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? "")));
  expect(found, `one KPI card labelled ${label}`).toHaveLength(1);
  return found[0];
}

// A KPI card's big value (with its unit after it).
const valueOf = (section: string) => textOf(section.match(/<p class="mt-1\.5 text-\[34px\][^"]*">([\s\S]*?)<\/p>/)?.[1] ?? "");

const CARDS = {
  submission: /^Submission rate/i,
  opened: /^Opened/i,
  completion: /^Completion/i,
  viewed: /^Answers viewed/i,
  previews: /^Previews/i,
  comments: /^Comments/i,
  spotify: /^Spotify opens/i,
};

type ChartProps = {
  title?: string;
  categories?: { key: string; label: string; highlighted?: boolean; dimmed?: boolean }[];
  series?: { key: string; label: string; color: string }[];
  values?: Record<string, Record<string, number | null>>;
  stacked?: boolean;
  unit?: "%" | "";
  emptyText?: string;
  [other: string]: unknown;
};

// Every chart marker in some markup: its name and props.
function charts(markup: string): { name: string; props: ChartProps }[] {
  return [...markup.matchAll(/<div data-test-chart="([^"]*)" data-test-props="([^"]*)"/g)].map((match) => ({
    name: match[1],
    props: JSON.parse(decode(match[2])) as ChartProps,
  }));
}
const columnCharts = (markup: string) => charts(markup).filter((chart) => chart.name === "ColumnChart").map((chart) => chart.props);

// A column chart's values, category by category, series by series.
const grid = (chart: ChartProps) =>
  (chart.categories ?? []).map((category) => (chart.series ?? []).map((series) => chart.values?.[category.key]?.[series.key] ?? null));

const submissionChart = (markup: string) => {
  const found = columnCharts(markup).filter((chart) => chart.unit === "%" && chart.series?.length === 1);
  expect(found, "one submission rate column chart").toHaveLength(1);
  return found[0];
};

// The sparkline's line for some values, as the page's cards draw it.
function sparklinePath(values: number[]): string {
  const markup = renderToStaticMarkup(createElement(Sparkline, { values, label: "x" }));
  const path = markup.match(/<path d="([^"]*)" fill="none"/);
  if (!path) throw new Error("Test set-up: no line in the sparkline.");
  return path[1];
}

// The dropdown's options, in order: their words, value and whether chosen.
function dropdown(markup: string) {
  const selects = [...markup.matchAll(/<select[\s\S]*?<\/select>/g)].map((match) => match[0]);
  const select = selects.find((one) => textOf(one).includes("All prompts"));
  expect(select, "a dropdown with \"All prompts\"").toBeDefined();
  return [...select!.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].map((option) => ({
    label: textOf(option[2]),
    value: decode(option[1].match(/value="([^"]*)"/)?.[1] ?? ""),
    selected: /\sselected(=""|\s|$)/.test(option[1]),
  }));
}

// The per-prompt table's row for a prompt: its cells' words, in order.
function tableRow(markup: string, promptText: string): string[] {
  const tables = [...markup.matchAll(/<table[\s\S]*?<\/table>/g)].map((match) => match[0]);
  const rows = tables.flatMap((table) => [...table.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map((row) => row[0]));
  const found = rows
    .map((row) => [...row.matchAll(/<t[hd][\s>][\s\S]*?<\/t[hd]>/g)].map((cell) => textOf(cell[0])))
    .filter((cells) => cells.some((cell) => cell.includes(promptText)));
  expect(found, `one table row for "${promptText}"`).toHaveLength(1);
  return found[0];
}

// The 14 figures after the prompt's own cell: eligible, opened, answered,
// submission rate, open rate, completion rate, views, average views per
// answer, average reach, previews listened, comments, unique commenters,
// openers who viewed an answer (%) and Spotify opens.
function figuresAfterPrompt(cells: string[], promptText: string): string[] {
  const at = cells.findIndex((cell) => cell.includes(promptText));
  return cells.slice(at + 1, at + 15);
}

// Compares a row's figures with what's expected: "–" exactly; "N%" as a
// whole-number percentage; other numbers by value (so 2.2 or 2.20 both do).
function sameFigures(shown: string[], expected: (string | number)[]) {
  expect(shown).toHaveLength(expected.length);
  const normal = shown.map((cell, index) => {
    const want = expected[index];
    if (want === "–") return cell;
    if (typeof want === "string" && want.endsWith("%")) return /^\d+%$/.test(cell) ? cell : `not a whole percentage: ${cell}`;
    const number = /^[\d,]+(\.\d+)?$/.test(cell) ? Number(cell.replace(/,/g, "")) : `not a number: ${cell}`;
    return number;
  });
  expect(normal).toEqual(expected);
}

beforeEach(() => {
  loadMixPrompts.mockReset();
  loadMixTimeline.mockReset();
  requireAdmin.mockReset();
  requireAdmin.mockResolvedValue({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  for (const recorder of Object.values(recorders)) recorder.mockReset();
  loadMixPrompts.mockResolvedValue(PROMPTS);
  loadMixTimeline.mockResolvedValue(TIMELINE);
  vi.useFakeTimers({ now: SATURDAY, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

// --- The dropdown ----------------------------------------------------------------------------

describe("the prompt dropdown", () => {
  it("offers \"All prompts\" first, then every opened prompt newest first, by its Tuesday and its words", async () => {
    const options = dropdown(await renderPage());
    expect(options.map((option) => option.label)).toEqual([
      "All prompts",
      "Tue 15 Dec · A song for a long drive",
      "Tue 8 Dec · Your summer anthem",
      "Tue 1 Dec · A song for a rainy Sunday",
      "Tue 24 Nov · Your first concert",
    ]);
  });

  it("gives each prompt's option its id, for ?prompt=<id>", async () => {
    const options = dropdown(await renderPage());
    expect(options.slice(1).map((option) => option.value)).toEqual([P4, P3, P2, P1]);
    expect([P1, P2, P3, P4]).not.toContain(options[0].value);
  });

  it("has \"All prompts\" chosen when there's no ?prompt=", async () => {
    const options = dropdown(await renderPage());
    expect(options.filter((option) => option.selected).map((option) => option.label)).toEqual(["All prompts"]);
  });

  it("has the prompt in ?prompt= chosen", async () => {
    const options = dropdown(await renderPage({ prompt: P3 }));
    expect(options.filter((option) => option.selected).map((option) => option.label)).toEqual(["Tue 8 Dec · Your summer anthem"]);
  });

  it("falls back to \"All prompts\" for an id that isn't a prompt, or ?prompt= given more than once", async () => {
    for (const search of [{ prompt: "55555555-5555-4555-8555-555555555555" }, { prompt: "nonsense" }, { prompt: [P3, P2] }]) {
      const options = dropdown(await renderPage(search));
      expect(options.filter((option) => option.selected).map((option) => option.label), JSON.stringify(search)).toEqual(["All prompts"]);
    }
  });

  it("checks the visitor is an admin", async () => {
    await renderPage();
    expect(requireAdmin).toHaveBeenCalled();
  });

  it("loads no figures for someone who isn't an admin", async () => {
    requireAdmin.mockRejectedValue(new Error("notFound"));
    const markup = await renderPage().catch(() => "");
    expect(requireAdmin).toHaveBeenCalled();
    expect(loadMixPrompts).not.toHaveBeenCalled();
    expect(markup).not.toContain("Your summer anthem");
  });
});

// --- The KPI cards ------------------------------------------------------------------------------

describe("the KPI cards with \"All prompts\" (the latest prompt, against the one before)", () => {
  it("shows the submission rate as a percentage and \"N of M\", with the change against the prompt before", async () => {
    const section = card(await renderPage(), CARDS.submission);
    expect(valueOf(section).startsWith("25%")).toBe(true);
    expect(textOf(section)).toContain("8 of 32");
    // 25% against 50%.
    expect(textOf(section)).toMatch(/▼\s*25|[-−]\s*25/);
  });

  it("shows how many opened, with the open rate", async () => {
    const section = card(await renderPage(), CARDS.opened);
    expect(valueOf(section)).toMatch(/^16\b/);
    expect(textOf(section)).toContain("50%");
  });

  it("shows the completion rate, with \"N opened but didn't answer\"", async () => {
    const section = card(await renderPage(), CARDS.completion);
    expect(valueOf(section).startsWith("50%")).toBe(true);
    expect(textOf(section)).toContain("8 opened but didn't answer");
  });

  it("shows answers viewed, with the average views per answer", async () => {
    const section = card(await renderPage(), CARDS.viewed);
    expect(valueOf(section)).toMatch(/^12\b/);
    expect(textOf(section)).toContain("1.5");
  });

  it("shows previews listened to", async () => {
    expect(valueOf(card(await renderPage(), CARDS.previews))).toMatch(/^9\b/);
  });

  it("shows comments, with comments per answer and unique commenters", async () => {
    const section = card(await renderPage(), CARDS.comments);
    expect(valueOf(section)).toMatch(/^6\b/);
    // 6 comments on 8 answers; 3 people wrote them.
    expect(textOf(section)).toContain("0.75");
    expect(textOf(section).replace(valueOf(section), "")).toMatch(/\b3\b/);
  });

  it("shows Spotify opens from the mix", async () => {
    expect(valueOf(card(await renderPage(), CARDS.spotify))).toMatch(/^3\b/);
  });

  it("gives every card a small trend across prompts", async () => {
    const markup = await renderPage();
    for (const [name, label] of Object.entries(CARDS)) {
      expect(card(markup, label), name).toMatch(/role="img"/);
    }
  });

  it("draws the trends oldest first: submission rates, views and comments per prompt", async () => {
    const markup = await renderPage();
    expect(card(markup, CARDS.submission)).toContain(`d="${sparklinePath([25, 40, 50, 25])}"`);
    expect(card(markup, CARDS.viewed)).toContain(`d="${sparklinePath([8, 15, 33, 12])}"`);
    expect(card(markup, CARDS.comments)).toContain(`d="${sparklinePath([3, 6, 9, 6])}"`);
  });
});

describe("the KPI cards with one prompt chosen", () => {
  it("show that prompt's figures", async () => {
    const markup = await renderPage({ prompt: P3 });
    expect(valueOf(card(markup, CARDS.submission)).startsWith("50%")).toBe(true);
    expect(textOf(card(markup, CARDS.submission))).toContain("15 of 30");
    expect(valueOf(card(markup, CARDS.opened))).toMatch(/^20\b/);
    expect(textOf(card(markup, CARDS.opened))).toContain("67%");
    expect(valueOf(card(markup, CARDS.completion)).startsWith("75%")).toBe(true);
    expect(textOf(card(markup, CARDS.completion))).toContain("5 opened but didn't answer");
    expect(valueOf(card(markup, CARDS.viewed))).toMatch(/^33\b/);
    expect(textOf(card(markup, CARDS.viewed))).toContain("2.2");
    expect(valueOf(card(markup, CARDS.previews))).toMatch(/^11\b/);
    expect(valueOf(card(markup, CARDS.comments))).toMatch(/^9\b/);
    expect(textOf(card(markup, CARDS.comments))).toContain("0.6");
    expect(valueOf(card(markup, CARDS.spotify))).toMatch(/^7\b/);
  });

  it("show the change against the prompt before it", async () => {
    // 50% against P2's 40%.
    expect(textOf(card(await renderPage({ prompt: P3 }), CARDS.submission))).toMatch(/▲\s*10|\+\s*10/);
  });

  it("show \"–\" for opened, completion, previews and Spotify opens on a prompt from before tracking", async () => {
    const markup = await renderPage({ prompt: P1 });
    expect(valueOf(card(markup, CARDS.submission)).startsWith("25%")).toBe(true);
    expect(valueOf(card(markup, CARDS.opened))).toMatch(/^–/);
    expect(valueOf(card(markup, CARDS.completion))).toMatch(/^–/);
    expect(valueOf(card(markup, CARDS.previews))).toMatch(/^–/);
    expect(valueOf(card(markup, CARDS.spotify))).toMatch(/^–/);
    // Answers, views and comments have full history.
    expect(valueOf(card(markup, CARDS.viewed))).toMatch(/^8\b/);
    expect(valueOf(card(markup, CARDS.comments))).toMatch(/^3\b/);
  });
});

describe("the KPI cards for a prompt that's still open", () => {
  it("say \"so far\"", async () => {
    vi.setSystemTime(WEDNESDAY);
    const markup = await renderPage();
    expect(textOf(card(markup, CARDS.submission))).toContain("so far");
    expect(valueOf(card(markup, CARDS.submission)).startsWith("25%")).toBe(true);
  });

  it("don't say \"so far\" once it has closed", async () => {
    const markup = await renderPage();
    expect(valueOf(card(markup, CARDS.submission)).startsWith("25%")).toBe(true);
    expect(textOf(card(markup, CARDS.submission))).not.toContain("so far");
  });
});

// --- The charts -------------------------------------------------------------------------------

describe("the submission rate per prompt chart", () => {
  it("has a column per prompt, oldest first, labelled by date, valued in whole-number percentages", async () => {
    const chart = submissionChart(await renderPage());
    const labels = (chart.categories ?? []).map((category) => category.label);
    expect(labels).toHaveLength(4);
    ["24 Nov", "1 Dec", "8 Dec", "15 Dec"].forEach((date, index) => expect(labels[index]).toContain(date));
    expect(grid(chart)).toEqual([[25], [40], [50], [25]]);
  });

  it("highlights nothing with \"All prompts\"", async () => {
    const chart = submissionChart(await renderPage());
    expect((chart.categories ?? []).map((category) => [Boolean(category.highlighted), Boolean(category.dimmed)])).toEqual([
      [false, false],
      [false, false],
      [false, false],
      [false, false],
    ]);
    expect(chart.categories).toHaveLength(4);
  });

  it("highlights the chosen prompt's column and dims the rest, keeping every prompt for context", async () => {
    const chart = submissionChart(await renderPage({ prompt: P3 }));
    expect(grid(chart)).toEqual([[25], [40], [50], [25]]);
    expect((chart.categories ?? []).map((category) => [Boolean(category.highlighted), Boolean(category.dimmed)])).toEqual([
      [false, true],
      [false, true],
      [true, false],
      [false, true],
    ]);
  });
});

describe("the open vs completion chart", () => {
  it("with \"All prompts\": two columns per tracked prompt (open rate, completion rate), leaving out prompts without tracking", async () => {
    const found = columnCharts(await renderPage()).filter((chart) => chart.series?.length === 2);
    expect(found).toHaveLength(1);
    const [chart] = found;
    expect(chart.unit).toBe("%");
    expect((chart.series ?? []).map((series) => series.label)).toEqual([expect.stringMatching(/open/i), expect.stringMatching(/complet/i)]);
    const labels = (chart.categories ?? []).map((category) => category.label);
    expect(labels).toHaveLength(3);
    ["1 Dec", "8 Dec", "15 Dec"].forEach((date, index) => expect(labels[index]).toContain(date));
    expect(grid(chart)).toEqual([
      [48, 83],
      [67, 75],
      [50, 50],
    ]);
  });

  it("with one prompt chosen: an hour-by-hour line of people who've opened and answered so far", async () => {
    const markup = await renderPage({ prompt: P3 });
    expect(loadMixTimeline).toHaveBeenCalledWith(P3);
    const lines = charts(markup).filter((chart) => holdsTimeline(chart.props));
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(columnCharts(markup).filter((chart) => chart.series?.length === 2)).toEqual([]);
  });
});

// Whether a chart's props hold the running totals, hour by hour: either a
// list with one entry per hour whose numbers include that hour's opened and
// answered so far, or one list of each.
function holdsTimeline(props: unknown): boolean {
  const lists: unknown[][] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      lists.push(value);
      value.forEach(walk);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk(props);
  const numbersIn = (value: unknown): number[] => {
    if (typeof value === "number") return [value];
    if (Array.isArray(value)) return value.flatMap(numbersIn);
    if (value && typeof value === "object") return Object.values(value).flatMap(numbersIn);
    return [];
  };
  const byHour = lists.some(
    (list) =>
      list.length === OPENED_SO_FAR.length &&
      list.every((entry, index) => {
        const numbers = numbersIn(entry);
        return numbers.includes(OPENED_SO_FAR[index]) && numbers.includes(ANSWERED_SO_FAR[index]);
      }),
  );
  const same = (list: unknown[], expected: number[]) => JSON.stringify(list) === JSON.stringify(expected);
  const bySeries = lists.some((list) => same(list, OPENED_SO_FAR)) && lists.some((list) => same(list, ANSWERED_SO_FAR));
  return byHour || bySeries;
}

describe("the submissions by day chart", () => {
  it("with \"All prompts\": stacked columns per prompt for days 1 to 4", async () => {
    const found = columnCharts(await renderPage()).filter((chart) => chart.stacked === true);
    expect(found).toHaveLength(1);
    const [chart] = found;
    expect((chart.series ?? []).map((series) => series.label)).toEqual(["Tuesday", "Wednesday", "Thursday", "Friday"]);
    expect(chart.categories).toHaveLength(4);
    expect(grid(chart)).toEqual([
      [2, 2, 1, 0],
      [4, 3, 2, 1],
      [6, 4, 3, 2],
      [3, 2, 1, 2],
    ]);
  });

  it("with one prompt chosen: that prompt's four days, and how many came in the last 6 hours before close", async () => {
    const markup = await renderPage({ prompt: P3 });
    const counts = columnCharts(markup).filter((chart) => chart.unit !== "%");
    expect(counts.map((chart) => grid(chart).flat())).toContainEqual([6, 4, 3, 2]);
    expect(textOf(markup)).toContain("2 in the last 6 hours before close");
  });
});

// --- The table -----------------------------------------------------------------------------------

describe("the per-prompt table", () => {
  it("has one row per prompt with \"All prompts\"", async () => {
    const markup = await renderPage();
    for (const text of ["Your first concert", "A song for a rainy Sunday", "Your summer anthem", "A song for a long drive"]) {
      expect(tableRow(markup, text).length).toBeGreaterThanOrEqual(16);
    }
  });

  it("gives a fully tracked prompt's figures, rates as whole numbers", async () => {
    const cells = tableRow(await renderPage(), "Your summer anthem");
    expect(cells.some((cell) => cell.includes("8 Dec"))).toBe(true);
    sameFigures(figuresAfterPrompt(cells, "Your summer anthem"), [30, 20, 15, "50%", "67%", "75%", 33, 2.2, "58%", 11, 9, 6, "70%", 7]);
  });

  it("shows \"–\" for the figures a prompt from before tracking doesn't have", async () => {
    const cells = tableRow(await renderPage(), "Your first concert");
    sameFigures(figuresAfterPrompt(cells, "Your first concert"), [20, "–", 5, "25%", "–", "–", 8, 1.6, "40%", "–", 3, 2, "–", "–"]);
  });

  it("labels a prompt that was open when tracking started \"partly tracked\", with its figures as recorded", async () => {
    const markup = await renderPage();
    const cells = tableRow(markup, "A song for a rainy Sunday");
    expect(cells.join(" ")).toMatch(/partly tracked/i);
    expect(tableRow(markup, "Your summer anthem").join(" ")).not.toMatch(/partly tracked/i);
    sameFigures(figuresAfterPrompt(cells, "A song for a rainy Sunday"), [25, 12, 10, "40%", "48%", "83%", 15, 1.5, "55%", 4, 6, 4, "50%", 2]);
  });

  it("has just the chosen prompt's row when one is chosen", async () => {
    const markup = await renderPage({ prompt: P3 });
    sameFigures(figuresAfterPrompt(tableRow(markup, "Your summer anthem"), "Your summer anthem"), [30, 20, 15, "50%", "67%", "75%", 33, 2.2, "58%", 11, 9, 6, "70%", 7]);
    const tables = [...markup.matchAll(/<table[\s\S]*?<\/table>/g)].map((match) => textOf(match[0])).join(" ");
    expect(tables).not.toContain("A song for a long drive");
    expect(tables).not.toContain("Your first concert");
  });

  it("shows \"–\" for rates and averages with nothing to divide by: no answers, nobody opened", async () => {
    loadMixPrompts.mockResolvedValue([
      prompt(P4, "2026-12-15", "A song for a long drive", { eligible: 12, answers: 0, opened: 0, viewersWhoOpened: 0 }),
    ]);
    const cells = tableRow(await renderPage(), "A song for a long drive");
    sameFigures(figuresAfterPrompt(cells, "A song for a long drive"), [12, 0, 0, "0%", "0%", "–", 0, "–", "–", 0, 0, 0, "–", 0]);
  });

  it("shows \"–\" for the submission and open rates when nobody was eligible", async () => {
    loadMixPrompts.mockResolvedValue([prompt(P4, "2026-12-15", "A song for a long drive", { eligible: 0 })]);
    const cells = tableRow(await renderPage(), "A song for a long drive");
    const figures = figuresAfterPrompt(cells, "A song for a long drive");
    expect([figures[3], figures[4]]).toEqual(["–", "–"]);
  });
});

// --- Empty, error, and recording nothing ------------------------------------------------------

describe("with no prompts yet", () => {
  it("says \"No Midweek Mix prompts yet\" and offers only \"All prompts\"", async () => {
    loadMixPrompts.mockResolvedValue([]);
    const markup = await renderPage();
    expect(textOf(markup)).toContain("No Midweek Mix prompts yet");
    expect(dropdown(markup).map((option) => option.label)).toEqual(["All prompts"]);
  });
});

describe("when the figures can't be loaded", () => {
  const MESSAGE = "Couldn't load the Midweek Mix figures. Please try again.";

  it("says so when the prompts fail to load", async () => {
    loadMixPrompts.mockRejectedValue(new Error("Loading the Midweek Mix failed"));
    const markup = await renderPage();
    expect(textOf(markup)).toContain(MESSAGE);
    expect(markup).not.toContain("min-h-[168px]");
  });

  it("says so when the chosen prompt's timeline fails to load", async () => {
    loadMixTimeline.mockRejectedValue(new Error("Loading the timeline failed"));
    const markup = await renderPage({ prompt: P3 });
    expect(textOf(markup)).toContain(MESSAGE);
  });

  it("doesn't show it when everything loads", async () => {
    const markup = await renderPage({ prompt: P3 });
    expect(textOf(markup)).not.toContain(MESSAGE);
    expect(textOf(markup)).toContain("Your summer anthem");
  });
});

describe("visiting the page", () => {
  it("records no visit, and no mix open, view, listen or Spotify open", async () => {
    const markup = await renderPage();
    await renderPage({ prompt: P3 });
    expect(dropdown(markup).length).toBe(5);
    expect(fake().wasCalled("rpc:record_visit")).toBe(false);
    for (const key of ["rpc:record_mix_open", "rpc:record_mix_listen", "rpc:record_mix_spotify_open", "rpc:record_spotify_open", "table:mix_views"]) {
      expect(fake().wasCalled(key), key).toBe(false);
    }
    for (const recorder of Object.values(recorders)) expect(recorder).not.toHaveBeenCalled();
  });
});
