// Spotify opens in the admin centre (src/features/admin/data.ts,
// users-table.ts and users-view.tsx): the Users table's "Spotify opens"
// column (all time), and the Overview's figures behind its "Spotify opens"
// card and chart: opens per Brisbane day over the chosen 30 days / 90 days /
// All, this calendar month so far and the whole of last month.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAdminUsers, loadOverview } from "@/features/admin/data";
import { sortUsers, type AdminUserRow } from "@/features/admin/users-table";
import { UsersView } from "@/features/admin/users-view";
import { fake } from "../support/fake-supabase";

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

const userRow = (id: string, name: string, playbacks: number, spotifyOpens: number | undefined, createdAt: string) => ({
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
  playbacks,
  ...(spotifyOpens === undefined ? {} : { spotify_opens: spotifyOpens }),
  mix_answers: 0,
  mix_listens: 0,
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

const USERS = [
  userRow("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Some", 12, 7, "2026-11-26T03:00:00.000Z"),
  userRow("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Never", 30, 0, "2026-12-01T09:30:00.000Z"),
  userRow("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Lots", 3, 163, "2026-11-28T09:30:00.000Z"),
];

describe("the Users table's Spotify opens", () => {
  it("gives each person's Spotify opens from admin_users(), all time", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(rows.map((row) => ({ name: row.name, spotifyOpens: row.spotifyOpens }))).toEqual([
      { name: "Some", spotifyOpens: 7 },
      { name: "Never", spotifyOpens: 0 },
      { name: "Lots", spotifyOpens: 163 },
    ]);
  });

  it("keeps every other column, playbacks included, alongside Spotify opens", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(rows[0]).toEqual({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Some",
      signUpMethod: "email",
      createdAt: "2026-11-26T03:00:00.000Z",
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
      playbacks: 12,
      spotifyOpens: 7,
      mixAnswers: 0,
      mixListens: 0,
      pickRate: null,
      lastFour: null,
      streak: null,
      firstReveal: null,
      revealOpenRate: null,
      revealsSincePick: null,
    });
  });

  it("shows 0 for someone who has never opened Spotify, alongside people who have", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    const never = rows.find((row) => row.name === "Never");
    const some = rows.find((row) => row.name === "Some");
    expect({ never: never?.spotifyOpens, some: some?.spotifyOpens }).toEqual({ never: 0, some: 7 });
  });

  it("sorts by Spotify opens, largest first or smallest first, like the other number columns", async () => {
    fake().answer("rpc:admin_users", { data: USERS });
    const rows = await loadAdminUsers();
    expect(sortUsers(rows, "spotifyOpens", "desc").map((row) => row.name)).toEqual(["Lots", "Some", "Never"]);
    expect(sortUsers(rows, "spotifyOpens", "asc").map((row) => row.name)).toEqual(["Never", "Some", "Lots"]);
  });
});

describe("the Users view's Spotify opens column", () => {
  const person = (name: string, spotifyOpens: number, playbacks: number): AdminUserRow => ({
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
    playbacks,
    spotifyOpens,
    mixAnswers: 0,
    mixListens: 0,
    pickRate: null,
    lastFour: null,
    streak: null,
    firstReveal: null,
    revealOpenRate: null,
    revealsSincePick: null,
  });

  // The text of each heading, and each row's cells, in order (tags stripped).
  function table(markup: string) {
    const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/[▲▼⇅]/g, "").trim();
    const head = markup.slice(markup.indexOf("<thead"), markup.indexOf("</thead>"));
    const headings = [...head.matchAll(/<th[\s>][\s\S]*?<\/th>/g)].map((cell) => strip(cell[0]));
    const body = markup.slice(markup.indexOf("<tbody"), markup.indexOf("</tbody>"));
    const rows = [...body.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map((row) =>
      [...row[0].matchAll(/<t[hd][\s>][\s\S]*?<\/t[hd]>/g)].map((cell) => strip(cell[0])),
    );
    return { headings, rows };
  }

  it("has a 'Spotify opens' heading, alongside 'Playbacks'", () => {
    const { headings } = table(renderToStaticMarkup(createElement(UsersView, { users: [person("Ana", 4, 9)] })));
    expect(headings).toContain("Spotify opens");
    expect(headings).toContain("Playbacks");
  });

  it("shows each person's Spotify opens under it, and 0 for someone who has never opened Spotify", () => {
    const { headings, rows } = table(
      renderToStaticMarkup(createElement(UsersView, { users: [person("Ana", 37, 9), person("Bo", 0, 21)] })),
    );
    const column = headings.indexOf("Spotify opens");
    expect(column).toBeGreaterThan(-1);
    const byName = Object.fromEntries(rows.map((cells) => [cells[0], cells[column]]));
    expect(byName).toEqual({ Ana: "37", Bo: "0" });
  });
});

// 2:30pm on 31 December UTC is 12:30am on 1 January 2027 in Brisbane, so
// "today" is already the 1st there (and this month is January).
const JUST_AFTER_MIDNIGHT = new Date("2026-12-31T14:30:00.000Z");
// 1:59pm on 31 December UTC is 11:59pm the same day in Brisbane.
const JUST_BEFORE_MIDNIGHT = new Date("2026-12-31T13:59:00.000Z");

const argsOf = (name: string) => fake().callsFor(`rpc:${name}`).map((call) => call.args[0]);

function answerSpotifyOpens(daily: { day: string; opens: number }[], months: { this_month: number; last_month: number }) {
  fake().answer("rpc:admin_daily_spotify_opens", { data: daily });
  fake().answer("rpc:admin_spotify_open_months", { data: [months] });
}

describe("loadOverview's Spotify opens", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUST_AFTER_MIDNIGHT);
    secretKey.used = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives opens per day, this month's total and last month's total", async () => {
    answerSpotifyOpens(
      [
        { day: "2026-12-30", opens: 6 },
        { day: "2026-12-31", opens: 0 },
        { day: "2027-01-01", opens: 3 },
      ],
      { this_month: 3, last_month: 41 },
    );
    const overview = await loadOverview("30");
    expect(overview.spotifyOpens).toEqual({
      daily: [
        { day: "2026-12-30", opens: 6 },
        { day: "2026-12-31", opens: 0 },
        { day: "2027-01-01", opens: 3 },
      ],
      thisMonth: 3,
      lastMonth: 41,
    });
  });

  it("keeps days with no opens as zeros, and gives 0 for both months when nobody has opened Spotify yet", async () => {
    answerSpotifyOpens(
      [
        { day: "2026-12-31", opens: 0 },
        { day: "2027-01-01", opens: 0 },
      ],
      { this_month: 0, last_month: 0 },
    );
    const overview = await loadOverview("30");
    expect(overview.spotifyOpens).toEqual({
      daily: [
        { day: "2026-12-31", opens: 0 },
        { day: "2027-01-01", opens: 0 },
      ],
      thisMonth: 0,
      lastMonth: 0,
    });
  });

  it("keeps the Spotify opens apart from the playbacks", async () => {
    answerSpotifyOpens([{ day: "2027-01-01", opens: 8 }], { this_month: 8, last_month: 2 });
    fake().answer("rpc:admin_daily_playbacks", { data: [{ day: "2027-01-01", plays: 50 }] });
    fake().answer("rpc:admin_playback_months", { data: [{ this_month: 50, last_month: 70 }] });
    const overview = await loadOverview("30");
    expect(overview.spotifyOpens).toEqual({ daily: [{ day: "2027-01-01", opens: 8 }], thisMonth: 8, lastMonth: 2 });
    expect(overview.playbacks).toEqual({ daily: [{ day: "2027-01-01", plays: 50 }], thisMonth: 50, lastMonth: 70 });
  });

  it("asks for the last 30 Brisbane days, ending today, for the 30-day chart", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(argsOf("admin_daily_spotify_opens")).toEqual([{ p_from: "2026-12-03", p_to: "2027-01-01" }]);
  });

  it("asks for the last 90 Brisbane days for the 90-day chart", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    await loadOverview("90");
    expect(argsOf("admin_daily_spotify_opens")).toEqual([{ p_from: "2026-10-04", p_to: "2027-01-01" }]);
  });

  it("asks from the first day with an open (no start date) for All", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    await loadOverview("all");
    expect(argsOf("admin_daily_spotify_opens")).toEqual([{ p_from: null, p_to: "2027-01-01" }]);
  });

  it("uses the same dates as the playbacks chart, in the same request", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    const playbacks = argsOf("admin_daily_playbacks");
    expect(playbacks).toHaveLength(3);
    expect(argsOf("admin_daily_spotify_opens")).toEqual(playbacks);
  });

  it("asks for the month totals with today's Brisbane date, whatever the chart's period", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    for (const range of ["30", "90", "all"] as const) {
      await loadOverview(range);
    }
    expect(argsOf("admin_spotify_open_months")).toEqual([
      { p_today: "2027-01-01" },
      { p_today: "2027-01-01" },
      { p_today: "2027-01-01" },
    ]);
  });

  it("counts 11:59pm in Brisbane as that day", async () => {
    vi.setSystemTime(JUST_BEFORE_MIDNIGHT);
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(argsOf("admin_daily_spotify_opens")).toEqual([{ p_from: "2026-12-02", p_to: "2026-12-31" }]);
    expect(argsOf("admin_spotify_open_months")).toEqual([{ p_today: "2026-12-31" }]);
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    answerSpotifyOpens([], { this_month: 0, last_month: 0 });
    await loadOverview("30");
    expect(fake().wasCalled("rpc:admin_daily_spotify_opens")).toBe(true);
    expect(fake().wasCalled("rpc:admin_spotify_open_months")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  // Whether loadOverview threw, without letting a resolved stub crash the test.
  const outcomeOf = () =>
    loadOverview("30").then(
      (overview) => ({ resolvedWith: overview }),
      (thrown: unknown) => thrown,
    );

  it("throws (so the page says it couldn't load the overview) when the daily Spotify opens fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_daily_spotify_opens", { error: { code: "42501", message: "Admins only" } });
    fake().answer("rpc:admin_spotify_open_months", { data: [{ this_month: 0, last_month: 0 }] });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_daily_spotify_opens")).toBe(true);
  });

  it("throws when the Spotify open month totals fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_daily_spotify_opens", { data: [] });
    fake().answer("rpc:admin_spotify_open_months", { error: { code: "42501", message: "Admins only" } });
    const outcome = await outcomeOf();
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_spotify_open_months")).toBe(true);
  });
});
