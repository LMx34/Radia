// The admin centre's Midweek Mix data (src/features/admin/data.ts), the Users
// table's two new columns, and the nav's new tab:
// - loadMixPrompts() reads admin_mix_prompts() and turns each row into
//   MixPromptFigures (oldest first, as the database gives them), with the
//   tracked-only figures null for a prompt with no tracking;
// - loadMixTimeline(promptId) reads admin_mix_timeline(p_prompt_id);
// - both use the logged-in person's own client (never the secret key) and
//   throw when the database fails;
// - loadAdminUsers() maps mix_answers and mix_listens onto mixAnswers and
//   mixListens, sortable like the other number columns, shown in the Users
//   table as "Mix answers" and "Mix previews";
// - the admin nav has a fourth tab, "Midweek Mix", at /admin/mix.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadAdminUsers, loadMixPrompts, loadMixTimeline } from "@/features/admin/data";
import { sortUsers, type AdminUserRow } from "@/features/admin/users-table";
import { UsersView } from "@/features/admin/users-view";
import { fake } from "../support/fake-supabase";

const pathname = vi.hoisted(() => ({ current: "/admin" }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => pathname.current,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

// The secret-key client must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

const { AdminNav } = await import("@/features/admin/nav");

const OLD = "11111111-1111-4111-8111-111111111111";
const MIDDLE = "22222222-2222-4222-8222-222222222222";
const NEW = "33333333-3333-4333-8333-333333333333";

const promptRow = (changes: Record<string, unknown>) => ({
  prompt_id: NEW,
  opens_on: "2026-12-15",
  prompt: "A song for a long drive",
  opens_at: "2026-12-14T14:00:00+00:00",
  closes_at: "2026-12-17T13:59:59+00:00",
  tracking: "full",
  eligible: 40,
  answers: 13,
  opened: 21,
  viewers_who_opened: 15,
  views: 30,
  listens: 12,
  comments: 9,
  commenters: 5,
  spotify_opens: 4,
  answers_day_1: 6,
  answers_day_2: 4,
  answers_day_3: 2,
  answers_day_4: 1,
  answers_final_6h: 2,
  avg_views_per_answer: 2.31,
  avg_reach_percent: 47.5,
  ...changes,
});

const PROMPT_ROWS = [
  promptRow({
    prompt_id: OLD,
    opens_on: "2026-12-01",
    prompt: "Your first concert",
    opens_at: "2026-11-30T14:00:00+00:00",
    closes_at: "2026-12-03T13:59:59+00:00",
    tracking: "none",
    eligible: 30,
    answers: 0,
    opened: 0,
    viewers_who_opened: 0,
    views: 0,
    listens: 0,
    comments: 0,
    commenters: 0,
    spotify_opens: 0,
    answers_day_1: 0,
    answers_day_2: 0,
    answers_day_3: 0,
    answers_day_4: 0,
    answers_final_6h: 0,
    avg_views_per_answer: null,
    avg_reach_percent: null,
  }),
  promptRow({
    prompt_id: MIDDLE,
    opens_on: "2026-12-08",
    prompt: "A song for a rainy Sunday",
    opens_at: "2026-12-07T14:00:00+00:00",
    closes_at: "2026-12-10T13:59:59+00:00",
    tracking: "partial",
    eligible: 35,
    answers: 9,
    opened: 11,
    viewers_who_opened: 7,
    views: 18,
    listens: 3,
    comments: 2,
    commenters: 2,
    spotify_opens: 1,
    answers_day_1: 5,
    answers_day_2: 3,
    answers_day_3: 1,
    answers_day_4: 0,
    answers_final_6h: 1,
    avg_views_per_answer: 2,
    avg_reach_percent: 61.25,
  }),
  promptRow({}),
];

describe("loadMixPrompts", () => {
  it("calls admin_mix_prompts() and turns each row into the page's figures, oldest first", async () => {
    fake().answer("rpc:admin_mix_prompts", { data: PROMPT_ROWS });
    const prompts = await loadMixPrompts();
    expect(fake().callsFor("rpc:admin_mix_prompts")).toHaveLength(1);
    expect(prompts.map((prompt) => prompt.id)).toEqual([OLD, MIDDLE, NEW]);
    expect(prompts[2]).toEqual({
      id: NEW,
      opensOn: "2026-12-15",
      prompt: "A song for a long drive",
      opensAt: "2026-12-14T14:00:00+00:00",
      closesAt: "2026-12-17T13:59:59+00:00",
      tracking: "full",
      eligible: 40,
      answers: 13,
      opened: 21,
      viewersWhoOpened: 15,
      views: 30,
      listens: 12,
      comments: 9,
      commenters: 5,
      spotifyOpens: 4,
      answersByDay: [6, 4, 2, 1],
      answersFinal6h: 2,
      avgViewsPerAnswer: 2.31,
      avgReachPercent: 47.5,
    });
  });

  it("keeps a partly tracked prompt's figures as recorded", async () => {
    fake().answer("rpc:admin_mix_prompts", { data: PROMPT_ROWS });
    const prompts = await loadMixPrompts();
    expect(prompts[1]).toEqual({
      id: MIDDLE,
      opensOn: "2026-12-08",
      prompt: "A song for a rainy Sunday",
      opensAt: "2026-12-07T14:00:00+00:00",
      closesAt: "2026-12-10T13:59:59+00:00",
      tracking: "partial",
      eligible: 35,
      answers: 9,
      opened: 11,
      viewersWhoOpened: 7,
      views: 18,
      listens: 3,
      comments: 2,
      commenters: 2,
      spotifyOpens: 1,
      answersByDay: [5, 3, 1, 0],
      answersFinal6h: 1,
      avgViewsPerAnswer: 2,
      avgReachPercent: 61.25,
    });
  });

  it("gives null for opened, viewers who opened, listens and Spotify opens when the prompt wasn't tracked, and for averages with nothing to average", async () => {
    fake().answer("rpc:admin_mix_prompts", { data: PROMPT_ROWS });
    const prompts = await loadMixPrompts();
    expect(prompts[0]).toEqual({
      id: OLD,
      opensOn: "2026-12-01",
      prompt: "Your first concert",
      opensAt: "2026-11-30T14:00:00+00:00",
      closesAt: "2026-12-03T13:59:59+00:00",
      tracking: "none",
      eligible: 30,
      answers: 0,
      opened: null,
      viewersWhoOpened: null,
      views: 0,
      listens: null,
      comments: 0,
      commenters: 0,
      spotifyOpens: null,
      answersByDay: [0, 0, 0, 0],
      answersFinal6h: 0,
      avgViewsPerAnswer: null,
      avgReachPercent: null,
    });
  });

  it("gives null for the untracked figures even if the database sends them as null", async () => {
    fake().answer("rpc:admin_mix_prompts", {
      data: [promptRow({ tracking: "none", opened: null, viewers_who_opened: null, listens: null, spotify_opens: null })],
    });
    const [prompt] = await loadMixPrompts();
    expect(prompt).toMatchObject({ tracking: "none", opened: null, viewersWhoOpened: null, listens: null, spotifyOpens: null, answers: 13 });
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    secretKey.used = 0;
    fake().answer("rpc:admin_mix_prompts", { data: PROMPT_ROWS });
    await loadMixPrompts();
    expect(fake().wasCalled("rpc:admin_mix_prompts")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("throws when admin_mix_prompts() fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_mix_prompts", { error: { code: "42501", message: "Admins only" } });
    const outcome = await loadMixPrompts().then(
      (prompts) => ({ resolvedWith: prompts }),
      (thrown: unknown) => thrown,
    );
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_mix_prompts")).toBe(true);
  });
});

describe("loadMixTimeline", () => {
  const HOURS = [
    { hour: "2026-12-14T14:00:00+00:00", opens: 2, answers: 0 },
    { hour: "2026-12-14T15:00:00+00:00", opens: 0, answers: 1 },
    { hour: "2026-12-14T16:00:00+00:00", opens: 0, answers: 0 },
  ];

  it("calls admin_mix_timeline() for the prompt and gives each hour's opens and answers, in order", async () => {
    fake().answer("rpc:admin_mix_timeline", { data: HOURS });
    const hours = await loadMixTimeline(NEW);
    const calls = fake().callsFor("rpc:admin_mix_timeline");
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toEqual({ p_prompt_id: NEW });
    expect(hours).toEqual(HOURS);
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    secretKey.used = 0;
    fake().answer("rpc:admin_mix_timeline", { data: HOURS });
    await loadMixTimeline(NEW);
    expect(fake().wasCalled("rpc:admin_mix_timeline")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("throws when admin_mix_timeline() fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_mix_timeline", { error: { code: "42501", message: "Admins only" } });
    const outcome = await loadMixTimeline(NEW).then(
      (hours) => ({ resolvedWith: hours }),
      (thrown: unknown) => thrown,
    );
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_mix_timeline")).toBe(true);
  });
});

// --- The Users table ---------------------------------------------------------------

const userRow = (id: string, name: string, mixAnswers: number, mixListens: number, createdAt: string) => ({
  user_id: id,
  display_name: name,
  sign_up_method: "email",
  created_at: createdAt,
  last_seen_at: null,
  activity_score: 0,
  visits_7d: 0,
  visits_30d: 0,
  friends: 0,
  groups: 0,
  picks: 0,
  likes: 0,
  comments: 0,
  golden_given: 0,
  golden_received: 0,
  playbacks: 0,
  spotify_opens: 0,
  mix_answers: mixAnswers,
  mix_listens: mixListens,
  eligible_reveals: 0,
  eligible_picked: 0,
  recent_reveals: 0,
  recent_picked: 0,
  streak: 0,
  first_reveal_picked: null,
  tracked_picks: 0,
  tracked_opened: 0,
  reveals_since_pick: null,
});

// Newest first: Lots, Some, None (so sorting by joined date alone gives a different order).
const USERS = [
  userRow("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Some", 2, 9, "2026-12-01T09:30:00.000Z"),
  userRow("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "None", 0, 0, "2026-11-26T03:00:00.000Z"),
  userRow("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Lots", 5, 1, "2026-12-05T09:30:00.000Z"),
];

describe("loadAdminUsers' Midweek Mix columns", () => {
  it("gives each person's mix answers and mix previews heard from admin_users(), all time", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(rows.map((row) => ({ name: row.name, mixAnswers: row.mixAnswers, mixListens: row.mixListens }))).toEqual([
      { name: "Some", mixAnswers: 2, mixListens: 9 },
      { name: "None", mixAnswers: 0, mixListens: 0 },
      { name: "Lots", mixAnswers: 5, mixListens: 1 },
    ]);
  });

  it("keeps every other column alongside them", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(rows[0]).toEqual({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Some",
      signUpMethod: "email",
      createdAt: "2026-12-01T09:30:00.000Z",
      lastSeenAt: null,
      activityScore: 0,
      visits7d: 0,
      visits30d: 0,
      friends: 0,
      groups: 0,
      picks: 0,
      likes: 0,
      comments: 0,
      goldenGiven: 0,
      goldenReceived: 0,
      playbacks: 0,
      spotifyOpens: 0,
      mixAnswers: 2,
      mixListens: 9,
      pickRate: null,
      lastFour: null,
      streak: null,
      firstReveal: null,
      revealOpenRate: null,
      revealsSincePick: null,
    });
  });

  it("sorts by mix answers and by mix previews, largest first or smallest first", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(sortUsers(rows, "mixAnswers", "desc").map((row) => row.name)).toEqual(["Lots", "Some", "None"]);
    expect(sortUsers(rows, "mixAnswers", "asc").map((row) => row.name)).toEqual(["None", "Some", "Lots"]);
    expect(sortUsers(rows, "mixListens", "desc").map((row) => row.name)).toEqual(["Some", "Lots", "None"]);
    expect(sortUsers(rows, "mixListens", "asc").map((row) => row.name)).toEqual(["None", "Lots", "Some"]);
  });
});

const person = (name: string, mixAnswers: number, mixListens: number): AdminUserRow => ({
  id: `${name}-id`,
  name,
  signUpMethod: "email",
  createdAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: null,
  activityScore: 0,
  visits7d: 0,
  visits30d: 0,
  friends: 0,
  groups: 0,
  picks: 0,
  likes: 0,
  comments: 0,
  goldenGiven: 0,
  goldenReceived: 0,
  playbacks: 0,
  spotifyOpens: 0,
  mixAnswers,
  mixListens,
  pickRate: null,
  lastFour: null,
  streak: null,
  firstReveal: null,
  revealOpenRate: null,
  revealsSincePick: null,
});

// Each heading (with whether it's a sort button), and each row's cells, in order.
function table(users: AdminUserRow[]) {
  const markup = renderToStaticMarkup(createElement(UsersView, { users }));
  const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/[▲▼⇅]/g, "").trim();
  const head = markup.slice(markup.indexOf("<thead"), markup.indexOf("</thead>"));
  const headCells = [...head.matchAll(/<th[\s>][\s\S]*?<\/th>/g)].map((cell) => cell[0]);
  const headings = headCells.map(strip);
  const sortable = headCells.map((cell) => /<button[\s>]/.test(cell));
  const body = markup.slice(markup.indexOf("<tbody"), markup.indexOf("</tbody>"));
  const rows = [...body.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map((row) =>
    [...row[0].matchAll(/<t[hd][\s>][\s\S]*?<\/t[hd]>/g)].map((cell) => strip(cell[0])),
  );
  return { headings, sortable, rows };
}

describe("the Users view's Midweek Mix columns", () => {
  it("has sortable \"Mix answers\" and \"Mix previews\" headings", () => {
    const { headings, sortable } = table([person("Ana", 1, 2)]);
    const answers = headings.indexOf("Mix answers");
    const previews = headings.indexOf("Mix previews");
    expect(answers).toBeGreaterThan(-1);
    expect(previews).toBeGreaterThan(-1);
    expect([sortable[answers], sortable[previews]]).toEqual([true, true]);
  });

  it("shows each person's counts under them, and 0 for someone with none", () => {
    const { headings, rows } = table([person("Ana", 3, 14), person("Bo", 0, 0)]);
    const answers = headings.indexOf("Mix answers");
    const previews = headings.indexOf("Mix previews");
    const byName = Object.fromEntries(rows.map((cells) => [cells[0], [cells[answers], cells[previews]]]));
    expect(byName).toEqual({ Ana: ["3", "14"], Bo: ["0", "0"] });
  });

  it("keeps every column there was before", () => {
    const { headings } = table([person("Ana", 1, 2)]);
    for (const heading of ["Name", "Sign-up", "Joined", "Last seen", "Activity score", "Visits (7 days)", "Visits (30 days)", "Friends", "Groups", "Picks", "Likes", "Comments", "Playbacks", "Spotify opens"]) {
      expect(headings, heading).toContain(heading);
    }
    expect(headings).toContain("Mix answers");
  });
});

// --- The nav ------------------------------------------------------------------------

function tabs(path: string) {
  pathname.current = path;
  const markup = renderToStaticMarkup(createElement(AdminNav));
  return [...markup.matchAll(/<a([^>]*)>([\s\S]*?)<\/a>/g)].map((link) => ({
    href: link[1].match(/href="([^"]*)"/)?.[1],
    label: link[2].replace(/<[^>]*>/g, "").trim(),
    current: /aria-current="page"/.test(link[1]),
  }));
}

describe("the admin nav", () => {
  it("has a fourth tab, \"Midweek Mix\", at /admin/mix", () => {
    // (The Notifications tab is checked in notifications-data.test.ts, Feedback in feedback-data.test.ts,
    // and Radia Agents in agents-tab.test.ts.)
    const later = ["/admin/notifications", "/admin/feedback", "/admin/agents"];
    const others = tabs("/admin").filter(({ href }) => !later.includes(href ?? ""));
    expect(others.map(({ href, label }) => [href, label])).toEqual([
      ["/admin", "Overview"],
      ["/admin/users", "Users"],
      ["/admin/performance", "Performance"],
      ["/admin/mix", "Midweek Mix"],
    ]);
  });

  it("marks the Midweek Mix tab as the current page on /admin/mix, and only that tab", () => {
    expect(tabs("/admin/mix").filter((tab) => tab.current).map((tab) => tab.label)).toEqual(["Midweek Mix"]);
  });

  it("doesn't mark it on the other pages", () => {
    expect(tabs("/admin/users").filter((tab) => tab.current).map((tab) => tab.label)).toEqual(["Users"]);
    expect(tabs("/admin").find((tab) => tab.href === "/admin/mix")).toEqual({ href: "/admin/mix", label: "Midweek Mix", current: false });
  });
});
