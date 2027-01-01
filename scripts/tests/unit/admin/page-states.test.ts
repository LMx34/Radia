// How each admin page behaves around its figures: the admin check comes
// before anything is loaded, what's shown when loading fails, what the
// address chooses, and the differences between the Overview's cards that look
// alike. (./page-markup.test.ts compares whole pages.)
//
// Only the database (./database.ts), the admin check, next/link,
// next/navigation, Recharts (./recharts.ts) and the clock are stand-ins.
import { isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { activityOf, gifsOf, MIX, NOTIFICATIONS, NOW, opensOf, OVERVIEW, PERFORMANCE, playbacksOf, PROMPT_IDS, suggestionsOf, userRow } from "./figures";
import { all, hasClass, outline, section, textsOf, wordsOf, type Node } from "./outline";
import { withoutSchedule } from "./schedule";

const requireAdmin = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => {
  const { navigation } = await import("./draw-page");
  return { ...navigation, useRouter: () => ({ ...navigation.useRouter(), push }) };
});
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: OverviewPage } = await import("@/app/admin/page");
const { default: UsersPage } = await import("@/app/admin/users/page");
const { default: PerformancePage } = await import("@/app/admin/performance/page");
const { default: MixPage } = await import("@/app/admin/mix/page");
const { default: NotificationsPage } = await import("@/app/admin/notifications/page");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.reset();
  requireAdmin.mockReset().mockResolvedValue({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  push.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

const PAGES = [
  { name: "Overview", Page: OverviewPage, answers: OVERVIEW },
  { name: "Users", Page: UsersPage, answers: { admin_users: OVERVIEW.admin_users } },
  { name: "Performance", Page: PerformancePage, answers: PERFORMANCE },
  { name: "Midweek Mix", Page: MixPage, answers: MIX },
  { name: "Notifications", Page: NotificationsPage, answers: NOTIFICATIONS },
];

describe("the admin check", () => {
  it.each(PAGES)("loads nothing for the $name page when it refuses", async ({ Page, answers }) => {
    database.answers(answers);
    requireAdmin.mockRejectedValue(new Error("notFound"));
    await drawPage(Page).catch(() => null);
    expect(requireAdmin).toHaveBeenCalled();
    expect(database.calls).toEqual([]);
  });

  it.each(PAGES)("is finished before the $name page's figures are asked for", async ({ Page, answers }) => {
    database.answers(answers);
    let letIn: (admin: object) => void = () => {};
    requireAdmin.mockReturnValue(new Promise((resolve) => (letIn = resolve)));
    const drawing = drawPage(Page);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const callsBefore = database.calls.length;
    letIn({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
    await drawing;
    expect(requireAdmin).toHaveBeenCalled();
    expect(callsBefore).toBe(0);
    expect(database.calls.length).toBeGreaterThan(0);
  });
});

// --- When loading fails ------------------------------------------------------------------

const DOWN = { code: "57014", message: "Too slow" };
const MESSAGE_BOX = "bg-admin-card border border-admin-border p-5 rounded-lg text-admin-text-2";

// The last thing on the page, which is where a page's message goes.
const lastLine = (page: Node) => outline(page).split("\n").at(-1);

describe("a page whose figures can't be loaded", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const { answers } of PAGES) database.answers(answers);
  });

  it.each([
    {
      name: "Overview",
      Page: OverviewPage,
      fails: "admin_churn",
      heading: ["Overview", "Daily charts cover the last 30 days, in Brisbane days.", "30 days", "90 days", "All time"],
      message: "Couldn’t load the overview. Please try again.",
    },
    {
      name: "Users",
      Page: UsersPage,
      fails: "admin_users",
      heading: ["Users", "Every account. Click a column’s heading to sort by it, and again to reverse it. Times are Brisbane time."],
      message: "Couldn’t load the users. Please try again.",
    },
    {
      name: "Performance",
      Page: PerformancePage,
      fails: "admin_timing_daily",
      heading: ["Performance", "7 days", "30 days", "90 days"], // no subtitle
      message: "Couldn’t load the performance figures. Please try again.",
    },
    {
      name: "Midweek Mix",
      Page: MixPage,
      fails: "admin_mix_prompts",
      heading: ["Midweek Mix", "Opens, answers and what people do with each other’s answers, prompt by prompt. Times are Brisbane time.", "Prompt", "All prompts"],
      message: "Couldn’t load the Midweek Mix figures. Please try again.",
    },
    {
      name: "Notifications",
      Page: NotificationsPage,
      fails: "admin_notification_stats",
      heading: ["Notifications", "Who has notifications on, and what everyone else answered, as things stand now."],
      message: "Couldn’t load the notification figures. Please try again.",
    },
  ])("shows only its heading and its own message: $name", async ({ Page, fails, heading, message }) => {
    database.fail(fails, DOWN);
    // The Midweek Mix's prompt schedule still shows (mix-schedule-page.test.ts).
    const page = withoutSchedule(await drawPage(Page));
    expect(textsOf(page)).toEqual([...heading, message]);
    expect(lastLine(page)).toBe(`<div class="${MESSAGE_BOX}"> "${message}"`);
  });

  it("keeps the Midweek Mix's drop-down filled in, with the prompt chosen, when only its timeline fails", async () => {
    database.fail("admin_mix_timeline", DOWN);
    const page = withoutSchedule(await drawPage(MixPage, { prompt: PROMPT_IDS[2] }));
    expect(optionsOf(page)).toEqual([
      { value: "all", label: "All prompts", chosen: false },
      { value: PROMPT_IDS[3], label: "Tue 15 Dec · A song for a long drive", chosen: false },
      { value: PROMPT_IDS[2], label: "Tue 8 Dec · Your summer anthem", chosen: true },
      { value: PROMPT_IDS[1], label: "Tue 1 Dec · A song for a rainy Sunday afternoon spent doing nothing in…", chosen: false },
      { value: PROMPT_IDS[0], label: "Tue 24 Nov · Your first concert", chosen: false },
    ]);
    expect(all(page, "section")).toEqual([]);
    expect(lastLine(page)).toBe(`<div class="${MESSAGE_BOX}"> "Couldn’t load the Midweek Mix figures. Please try again."`);
  });

  it.each(["admin_retention_weeks", "admin_cohorts"])("shows the rest of the Overview when only the retention figures fail (%s)", async (name) => {
    const titlesOf = (page: Node) => all(page, "h2").map(wordsOf);
    const before = titlesOf(await drawPage(OverviewPage));
    database.fail(name, DOWN);
    const page = await drawPage(OverviewPage);
    const missing = ["Last week’s pickers who picked again", "New accounts that picked in their first reveal", "Reveal open rate", "Picks by join week"];
    expect(before).toEqual(expect.arrayContaining(missing));
    expect(titlesOf(page)).toEqual(before.filter((title) => !missing.includes(title)));
    // The message takes the three charts' place, after the submission rate.
    const charts = all(page, "div").filter((one) => one.children.includes(section(page, "Submission rate per week")))[0];
    expect(charts.children.slice(1, 4).map((child) => wordsOf(child).slice(0, 56))).toEqual([
      expect.stringMatching(/^Submission rate per week/),
      "Couldn’t load the retention figures. Please try again.",
      expect.stringMatching(/^Playbacks per day/),
    ]);
  });
});

// --- When there's nothing to draw -------------------------------------------------------------

// The message over the chart in the panel with this title, or null if it has none.
function emptyMessage(page: Node, title: string): string | null {
  const panels = all(page, "section").filter((one) => hasClass(one, "scroll-mt-20") && wordsOf(all(one, "h2")[0]) === title);
  expect(panels, `one panel titled "${title}"`).toHaveLength(1);
  const boxes = all(panels[0], (one) => one.children.some((child) => typeof child !== "string" && child.tag === "rc-size"));
  expect(boxes, `one chart under "${title}"`).toHaveLength(1);
  const messages = boxes[0].children.filter((child) => typeof child === "string" || child.tag !== "rc-size").map(wordsOf);
  return messages.length ? messages.join(" ") : null;
}

describe("a chart with nothing to draw", () => {
  const OVERVIEW_MESSAGES = {
    "Daily active users": "No visits recorded yet",
    "Submission rate per week": "No reveals in this period yet",
    "Last week’s pickers who picked again": "Nobody has had the chance to pick twice yet",
    "New accounts that picked in their first reveal": "No new accounts in this period",
    "Reveal open rate": "No fully tracked reveals yet",
    "Playbacks per day": "No playbacks recorded yet",
    "Spotify opens per day": "No Spotify opens recorded yet",
    "Friends via suggestions per day": "No friends added via suggestions yet",
    "GIF comments per day": "No GIF comments yet",
  };
  const overviewMessages = (page: Node) => Object.fromEntries(Object.keys(OVERVIEW_MESSAGES).map((title) => [title, emptyMessage(page, title)]));

  it("says so in its own words on the Overview", async () => {
    database.answers({
      ...OVERVIEW,
      admin_daily_activity: [],
      admin_pick_rate: [{ eligible: 0, picked: 0 }],
      admin_daily_playbacks: [],
      admin_daily_spotify_opens: [],
      admin_daily_suggestion_friends: [],
      admin_gif_comment_counts: [],
      admin_retention_weeks: [],
    });
    expect(overviewMessages(await drawPage(OverviewPage))).toEqual(OVERVIEW_MESSAGES);
  });

  it("says nothing on the Overview when there are figures", async () => {
    database.answers(OVERVIEW);
    expect(overviewMessages(await drawPage(OverviewPage))).toEqual(Object.fromEntries(Object.keys(OVERVIEW_MESSAGES).map((title) => [title, null])));
  });

  // One prompt, from before tracking, with no accounts and no answers by day to go on.
  const NOTHING = {
    admin_mix_prompts: [{ ...MIX.admin_mix_prompts[0], eligible: 0, answers: 0, answers_day_1: null, answers_day_2: null, answers_day_3: null, answers_day_4: null }],
    admin_mix_timeline: [],
    admin_mix_schedule: MIX.admin_mix_schedule,
  };
  const mixMessages = (page: Node, titles: string[]) => titles.map((title) => emptyMessage(page, title));
  const ALL_PROMPTS = ["Submission rate per prompt", "Open rate vs completion rate", "Answers by day"];
  const ONE_PROMPT = ["Submission rate per prompt", "Opened vs answered, hour by hour", "Answers by day"];

  it("says so in its own words on the Midweek Mix page, with every prompt or one", async () => {
    database.answers(NOTHING);
    expect(mixMessages(await drawPage(MixPage), ALL_PROMPTS)).toEqual(["No answers yet", "No opens recorded yet", "No answers yet"]);
    expect(mixMessages(await drawPage(MixPage, { prompt: PROMPT_IDS[0] }), ONE_PROMPT)).toEqual(["No answers yet", "Nobody opened it", "No answers"]);
  });

  it("says nothing on the Midweek Mix page when there are figures", async () => {
    database.answers(MIX);
    expect(mixMessages(await drawPage(MixPage), ALL_PROMPTS)).toEqual([null, null, null]);
    expect(mixMessages(await drawPage(MixPage, { prompt: PROMPT_IDS[2] }), ONE_PROMPT)).toEqual([null, null, null]);
  });
});

// --- What the address chooses ----------------------------------------------------------------

function optionsOf(page: Node) {
  return all(all(page, "select")[0], "option").map((option) => ({ value: option.attributes.value, label: wordsOf(option), chosen: "selected" in option.attributes }));
}

// The period links: where each goes, and whether it's the current one.
const periodLinks = (page: Node) =>
  all(all(page, (one) => one.attributes["aria-label"] === "Period")[0], "a").map((link) => [wordsOf(link), link.attributes.href, link.attributes["aria-current"] ?? ""]);

describe("the Overview's ?range=", () => {
  it.each([
    [{}, "2026-11-17", 0],
    [{ range: "30" }, "2026-11-17", 0],
    [{ range: "90" }, "2026-09-18", 1],
    [{ range: "all" }, null, 2],
    [{ range: "7" }, "2026-11-17", 0],
    [{ range: ["90", "all"] }, "2026-11-17", 0],
  ] as [Record<string, string | string[]>, string | null, number][])("%j starts the charts from %s", async (search, from, chosen) => {
    database.answers(OVERVIEW);
    const page = await drawPage(OverviewPage, search);
    expect(database.argsFor("admin_daily_activity")).toEqual([{ p_from: from, p_to: "2026-12-16" }]);
    expect(periodLinks(page)).toEqual(
      [["30 days", "/admin"], ["90 days", "/admin?range=90"], ["All time", "/admin?range=all"]].map((link, index) => [...link, index === chosen ? "true" : ""]),
    );
  });

  it.each([
    ["30", "the last 30 days", ""],
    ["90", "the last 90 days", ""],
    ["all", "all time", ", the last 26 at most"],
  ])("names the period wherever it applies (range=%s)", async (range, words, limit) => {
    database.answers(OVERVIEW);
    const page = await drawPage(OverviewPage, { range });
    const subtitle = (title: string) => {
      const panel = all(page, "section").filter((one) => hasClass(one, "scroll-mt-20") && wordsOf(all(one, "h2")[0]) === title)[0];
      return wordsOf(all(panel, "p")[0]);
    };
    expect(textsOf(page)[1]).toBe(`Daily charts cover ${words}, in Brisbane days.`);
    expect(subtitle("Submission rate per week")).toBe(
      `How many people picked, and the share of the accounts that existed at each Sunday reveal · revealed weeks over ${words}${limit}`,
    );
    expect(subtitle("Last week’s pickers who picked again")).toBe(`Of the people who picked the week before, how many picked again · revealed weeks over ${words}${limit}`);
    expect(subtitle("New accounts that picked in their first reveal")).toBe(
      `Of the accounts made in the week before each reveal, how many picked for it · revealed weeks over ${words}${limit}`,
    );
    expect(subtitle("Playbacks per day")).toBe(`Song previews played · 417 over ${words}`);
    expect(subtitle("Spotify opens per day")).toBe(`“Open in Spotify” taps on posts · 17 over ${words}`);
    expect(subtitle("Friends via suggestions per day")).toBe(`Friend requests from “People you might know” that were accepted · 8 over ${words}`);
    expect(subtitle("GIF comments per day")).toBe(`GIF comments and replies, Feed and Midweek Mix · 78 over ${words}`);
    expect(subtitle("Picks by join week")).toContain("always the latest 26 join weeks at most, whatever the period above");
  });
});

describe("the Performance page's ?period=", () => {
  it.each([
    [{}, "2026-12-10", 0, "The last 7 days, 10 Dec to 16 Dec"],
    [{ period: "7" }, "2026-12-10", 0, "The last 7 days, 10 Dec to 16 Dec"],
    [{ period: "30" }, "2026-11-17", 1, "The last 30 days, 17 Nov to 16 Dec"],
    [{ period: "90" }, "2026-09-18", 2, "The last 90 days, 18 Sept to 16 Dec"],
    [{ period: "14" }, "2026-12-10", 0, "The last 7 days, 10 Dec to 16 Dec"],
    [{ period: ["30", "90"] }, "2026-12-10", 0, "The last 7 days, 10 Dec to 16 Dec"],
  ] as [Record<string, string | string[]>, string, number, string][])("%j starts from %s", async (search, from, chosen, words) => {
    database.answers(PERFORMANCE);
    const page = await drawPage(PerformancePage, search);
    expect(database.argsFor("admin_timing_daily").map((args) => args.p_from)).toEqual([from, from, from, from]);
    expect(periodLinks(page)).toEqual(
      [["7 days", "/admin/performance"], ["30 days", "/admin/performance?period=30"], ["90 days", "/admin/performance?period=90"]].map((link, index) => [
        ...link,
        index === chosen ? "true" : "",
      ]),
    );
    // "Sep" or "Sept", depending on the version of Node.
    expect(textsOf(page)[1].replace(/\bSep\b/, "Sept")).toBe(`${words} (Brisbane). Times are what people wait for, measured on their devices.`);
  });
});

describe("the Midweek Mix page's ?prompt=", () => {
  it.each([
    ["nothing", {}, "all"],
    ["a known prompt", { prompt: PROMPT_IDS[1] }, PROMPT_IDS[1]],
    ["an unknown prompt", { prompt: "99999999-9999-4999-8999-999999999999" }, "all"],
    ["a prompt given twice", { prompt: [PROMPT_IDS[1], PROMPT_IDS[1]] }, "all"],
  ] as [string, Record<string, string | string[]>, string][])("chooses the right one for %s", async (_, search, chosen) => {
    database.answers(MIX);
    const page = await drawPage(MixPage, search);
    expect(optionsOf(page).filter((option) => option.chosen).map((option) => option.value)).toEqual([chosen]);
    // Only a chosen prompt's timeline is loaded.
    expect(database.argsFor("admin_mix_timeline")).toEqual(chosen === "all" ? [] : [{ p_prompt_id: chosen }]);
  });

  it("changes with the drop-down, keeping your place, with no query for all prompts", async () => {
    database.answers(MIX);
    const select = await findElement(MixPage({ searchParams: Promise.resolve({}) }), "select");
    const choose = select?.onChange as ((change: object) => void) | undefined;
    choose?.({ target: { value: PROMPT_IDS[1] }, currentTarget: { value: PROMPT_IDS[1] } });
    choose?.({ target: { value: "all" }, currentTarget: { value: "all" } });
    expect(push.mock.calls).toEqual([
      [`/admin/mix?prompt=${PROMPT_IDS[1]}`, { scroll: false }],
      ["/admin/mix", { scroll: false }],
    ]);
  });
});

// The props of the first element with this tag, calling each component on the way to it.
async function findElement(node: ReactNode | Promise<ReactNode>, tag: string): Promise<Record<string, unknown> | null> {
  const drawn = await node;
  if (Array.isArray(drawn)) {
    for (const child of drawn) {
      const found = await findElement(child, tag);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(drawn)) return null;
  if (drawn.type === tag) return drawn.props;
  if (typeof drawn.type === "function") return findElement((drawn.type as (props: object) => ReactNode)(drawn.props), tag);
  return findElement(drawn.props.children, tag);
}

// --- The Overview's cards ------------------------------------------------------------------------

const TONES = { "text-admin-up": "better", "text-admin-down": "worse", "text-admin-text-2": "neutral" };

// A KPI card: its value (with its unit), its change with its colour, and its detail.
function card(page: Node, label: string) {
  const found = all(page, "section").filter((one) => hasClass(one, "min-h-[168px]") && wordsOf(all(one, "h2")[0]) === label);
  expect(found, `one card labelled "${label}"`).toHaveLength(1);
  const [value, ...others] = all(found[0], "p");
  const change = others.find((one) => all(one, "span").length === 2);
  const [text, against] = change ? all(change, "span") : [];
  return {
    value: wordsOf(value),
    change: text ? [wordsOf(text), Object.entries(TONES).find(([name]) => hasClass(text, name))?.[1], wordsOf(against)] : null,
    detail: others.filter((one) => one !== change).map(wordsOf).join(" "),
  };
}

async function overviewCard(label: string, changes: Parameters<typeof database.answers>[0]) {
  database.answers({ ...OVERVIEW, ...changes });
  return card(await drawPage(OverviewPage), label);
}

// 1, 2, 3… for so many days, ending today.
const upTo = (days: number) => Array.from({ length: days }, (_, index) => index + 1);

describe("the Overview's cards for the last 7 days", () => {
  it.each([
    [0, "– to yesterday", null],
    [7, "– to yesterday", null],
    [8, "28 to yesterday", null],
    [14, "70 to yesterday", null],
    [15, "77 to yesterday", ["▲ 49", "better", "vs the 7 days before (28)"]],
  ])("shows playbacks only with enough days to measure (%s days)", async (days, value, change) => {
    expect(await overviewCard("Playbacks · last 7 days", { admin_daily_playbacks: playbacksOf(upTo(days)) })).toEqual({
      value,
      change,
      detail: "437 this month · 1,290 in all of last month",
    });
  });

  it.each([
    [0, "0 to yesterday", ["No change", "neutral", "vs the 7 days before (0)"]],
    [3, "3 to yesterday", ["▲ 3", "better", "vs the 7 days before (0)"]],
    [8, "28 to yesterday", ["▲ 28", "better", "vs the 7 days before (0)"]],
    [10, "42 to yesterday", ["▲ 39", "better", "vs the 7 days before (3)"]],
    [15, "77 to yesterday", ["▲ 49", "better", "vs the 7 days before (28)"]],
  ])("counts missing days as 0 for Spotify opens and friends via suggestions (%s days)", async (days, value, change) => {
    const changes = {
      admin_daily_spotify_opens: opensOf(upTo(days)),
      admin_daily_suggestion_friends: suggestionsOf(upTo(days).map((count) => [count * 2, count])),
    };
    expect(await overviewCard("Spotify opens · last 7 days", changes)).toEqual({ value, change, detail: "17 this month · 63 in all of last month" });
    const requests = Number.parseInt(value) * 2;
    expect(await overviewCard("Friends via suggestions · last 7 days", changes)).toEqual({
      value,
      change,
      detail: `${requests} requests sent in the same 7 days · 26 of 58 accepted all time`,
    });
  });

  it.each([
    [0, "0 to today"],
    [3, "6 to today"],
    [15, "84 to today"],
  ])("counts GIF comments up to today, with no change (%s days)", async (days, value) => {
    expect(await overviewCard("GIF comments · last 7 days", { admin_gif_comment_counts: gifsOf(upTo(days)) })).toEqual({
      value,
      change: null,
      detail: "178 all time · Feed and Midweek Mix, replies included",
    });
  });

  it.each([
    ["Playbacks · last 7 days", "admin_daily_playbacks", playbacksOf(upTo(15).reverse())],
    ["Spotify opens · last 7 days", "admin_daily_spotify_opens", opensOf(upTo(15).reverse())],
    ["Friends via suggestions · last 7 days", "admin_daily_suggestion_friends", suggestionsOf(upTo(15).reverse().map((count) => [count, count]))],
  ])("shows a fall as worse: %s", async (label, name, rows) => {
    expect((await overviewCard(label, { [name]: rows })).change).toEqual(["▼ 49", "worse", "vs the 7 days before (84)"]);
  });
});

describe("the Overview's other cards", () => {
  const picks = (thisWeek: number, lastWeek: number) => ({
    admin_pick_rate: ({ p_reveal_at }: Record<string, unknown>) => [{ eligible: 10, picked: Date.parse(String(p_reveal_at)) > NOW ? thisWeek : lastWeek }],
  });
  const churn = (now: number, before: number) => ({
    admin_churn: ({ p_reveal_at }: Record<string, unknown>) => [
      { ever_picked: 30, active: 1, at_risk: 2, came_back: 3, watchers: 4, churned: Date.parse(String(p_reveal_at)) > NOW - 7 * 86_400_000 ? now : before },
    ],
  });
  const joined = (...days: string[]) => ({ admin_users: days.map((day) => userRow({ created_at: `${day}T02:00:00.000Z` })) });

  it.each([
    [8, 5, "▲ 30 pts"],
    [2, 5, "▼ 30 pts"],
    [5, 5, "No change"],
  ])("keeps the change in who's picked grey, whichever way it goes (%s against %s)", async (now, before, text) => {
    expect(await overviewCard("Picked this week", picks(now, before))).toEqual({
      value: `${now * 10}% ${now} of 10`,
      change: [text, "neutral", "so far, vs last week’s final 50%"],
      detail: "For Sunday 20 December, 1pm Brisbane time",
    });
  });

  it.each([
    [5, 3, ["▲ 2", "worse", "vs a week ago (3)"]],
    [3, 5, ["▼ 2", "better", "vs a week ago (5)"]],
    [3, 3, ["No change", "neutral", "vs a week ago (3)"]],
  ])("shows more people churned as worse (%s against %s)", async (now, before, change) => {
    expect((await overviewCard("Churned", churn(now, before))).change).toEqual(change);
  });

  it.each([
    [["2026-12-16", "2026-12-10", "2026-12-09"], ["2 new", "better", "in the last 7 days, vs 1 the 7 days before"]],
    [["2026-12-16", "2026-12-09", "2026-12-03"], ["1 new", "worse", "in the last 7 days, vs 2 the 7 days before"]],
    [["2026-12-16", "2026-12-09", "2026-12-02"], ["1 new", "neutral", "in the last 7 days, vs 1 the 7 days before"]],
  ])("shows more new accounts as better (joined on %j)", async (days, change) => {
    expect((await overviewCard("Total users", joined(...days))).change).toEqual(change);
  });

  it.each([
    [[1], "– yesterday", null],
    [[3, 1], "3 yesterday", null],
    [[4, 0, 0, 0, 0, 0, 0, 6, 1], "6 yesterday", ["▲ 2", "better", "vs the same day the week before"]],
    [[6, 0, 0, 0, 0, 0, 0, 4, 1], "4 yesterday", ["▼ 2", "worse", "vs the same day the week before"]],
  ])("compares yesterday's active users with the same day a week before (%j)", async (days, value, change) => {
    const found = await overviewCard("Daily active users", { admin_daily_activity: activityOf(days) });
    expect([found.value, found.change]).toEqual([value, change]);
  });
});
