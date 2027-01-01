// The admin centre's tables, read the way a person does: each heading with
// the values under it. The figures (./figures.ts) are all different, so a
// value under the wrong heading shows. Sorting and filtering the Users table
// is in ./users-table-taps.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { MIX, NOW, OVERVIEW, PERFORMANCE, PROMPT_IDS, USERS } from "./figures";
import { all, hasClass, plainTimes, recordsOf, rowsOf, section, visibleTables, wordsOf, type Node } from "./outline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin: async () => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: OverviewPage } = await import("@/app/admin/page");
const { default: UsersPage } = await import("@/app/admin/users/page");
const { default: PerformancePage } = await import("@/app/admin/performance/page");
const { default: MixPage } = await import("@/app/admin/mix/page");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

const headingsOf = (table: Node) => rowsOf(table)[0].map(wordsOf);
// Each cell's own tag and scope, by row: a heading for the row, then values.
const cellTags = (table: Node) => rowsOf(table).slice(1).map((cells) => cells.map((cell) => `${cell.tag}${cell.attributes.scope ? ` ${cell.attributes.scope}` : ""}`));

describe("the Users table", () => {
  // Each heading's words, without its sorting arrow.
  const withoutArrows = (record: Record<string, string>) => Object.fromEntries(Object.entries(record).map(([heading, value]) => [heading.replace(/ [▲▼⇅]$/, ""), plainTimes(value)]));
  const draw = async () => {
    database.answers({ admin_users: USERS });
    return visibleTables(await drawPage(UsersPage))[0];
  };

  it("puts each value under its own heading, written as it should be", async () => {
    const [zoe, ben, cy] = recordsOf(await draw()).map(withoutArrows);
    expect(Object.entries(zoe)).toEqual([
      ["Name", "Zoë Hart"],
      ["Sign-up", "Google"],
      ["Joined", "27 Nov 2026"],
      ["Last seen", "16 Dec 2026, 9:05 am"],
      ["Activity score", "42.5"],
      ["Visits (7 days)", "5"],
      ["Visits (30 days)", "14"],
      ["Friends", "3"],
      ["Groups", "2"],
      ["Picks", "7"],
      ["Pick rate", "88%"],
      ["Last 4 reveals", "3/4"],
      ["Streak", "6"],
      ["First reveal", "Picked"],
      ["Reveals opened", "33%"],
      ["Likes", "1234"],
      ["Comments", "11"],
      ["Golden records given", "9"],
      ["Golden records received", "13"],
      ["Playbacks", "19"],
      ["Spotify opens", "4"],
      ["Mix answers", "8"],
      ["Mix previews", "16"],
    ]);
    expect(ben).toMatchObject({ Name: "Ben", "Sign-up": "Email", "Last seen": "9 Dec 2026, 2:00 pm", "Activity score": "0.0", "Pick rate": "0%", "Last 4 reveals": "0/2", Streak: "0", "First reveal": "Missed", "Reveals opened": "0%", Likes: "0" });
    expect(cy).toMatchObject({ Name: "Cy", "Sign-up": "apple", "Last seen": "Never", "Activity score": "0.0", "Pick rate": "–", "Last 4 reveals": "–", Streak: "–", "First reveal": "–", "Reveals opened": "–", Likes: "0" });
  });

  it("mutes the values that say nothing's happened, and only those", async () => {
    const table = await draw();
    const headings = headingsOf(table).map((heading) => heading.replace(/ [▲▼⇅]$/, ""));
    const muted = rowsOf(table)
      .slice(1)
      .map((cells) => headings.filter((_, index) => [cells[index], ...all(cells[index], "span")].some((one) => hasClass(one, "text-admin-text-2"))));
    const measured = ["Pick rate", "Last 4 reveals", "Streak", "First reveal", "Reveals opened"];
    const counts = ["Friends", "Groups", "Picks", ...measured, "Likes", "Comments", "Golden records given", "Golden records received", "Playbacks", "Spotify opens", "Mix answers", "Mix previews"];
    expect(muted).toEqual([
      [], // Zoë has done everything
      ["Activity score", "Visits (7 days)", ...counts], // Ben visited once in the last 30 days
      ["Last seen", "Activity score", "Visits (7 days)", "Visits (30 days)", ...counts],
    ]);
  });
});

describe("the Midweek Mix's 'Per prompt' table", () => {
  const draw = async (search = {}) => {
    database.answers(MIX);
    return visibleTables(section(await drawPage(MixPage, search), "Per prompt"))[0];
  };

  it("has a row per prompt, newest first, with each value under its own heading", async () => {
    const [newest, summer, rainy, first, ...others] = recordsOf(await draw());
    expect(others).toEqual([]);
    expect(Object.entries(summer)).toEqual([
      ["Date", "Tue 8 Dec"],
      ["Prompt", "Your summer anthem"],
      ["Eligible", "30"],
      ["Opened", "21"],
      ["Answered", "17"],
      ["Submission", "57%"],
      ["Open rate", "70%"],
      ["Completion", "81%"],
      ["Views", "33"],
      ["Views per answer", "1.94"],
      ["Average reach", "58%"],
      ["Previews", "11"],
      ["Comments", "9"],
      ["Commenters", "6"],
      ["Openers who viewed", "62%"],
      ["Spotify opens", "7"],
    ]);
    expect(newest).toEqual({
      Date: "Tue 15 Dec", Prompt: "A song for a long drive", Eligible: "32", Opened: "19", Answered: "8", Submission: "25%", "Open rate": "59%", Completion: "42%",
      Views: "1,012", "Views per answer": "126.5", "Average reach": "25%", Previews: "10", Comments: "5", Commenters: "2", "Openers who viewed": "21%", "Spotify opens": "3",
    });
    expect(rainy).toMatchObject({ Date: "Tue 1 Dec", Prompt: "A song for a rainy Sunday afternoon spent doing nothing in particular at all partly tracked", Opened: "12" });
    // Before tracking began, whatever needs it is a dash.
    expect(first).toEqual({
      Date: "Tue 24 Nov", Prompt: "Your first concert before tracking", Eligible: "20", Opened: "–", Answered: "5", Submission: "25%", "Open rate": "–", Completion: "–",
      Views: "8", "Views per answer": "–", "Average reach": "–", Previews: "–", Comments: "3", Commenters: "1", "Openers who viewed": "–", "Spotify opens": "–",
    });
  });

  it("has only the chosen prompt's row when there's one chosen", async () => {
    expect(recordsOf(await draw({ prompt: PROMPT_IDS[1] })).map((row) => row.Date)).toEqual(["Tue 1 Dec"]);
  });

  it("heads each row with its prompt", async () => {
    for (const tags of cellTags(await draw())) expect(tags).toEqual(["td", "th row", ...Array(14).fill("td")]);
  });
});

describe("the Performance page's 'Show figures' tables", () => {
  const draw = async (area: string) => {
    database.answers(PERFORMANCE);
    return visibleTables(section(await drawPage(PerformancePage), area));
  };

  it("has the measures with the target beside the one it's for, each value under its own heading", async () => {
    const [songs, ...others] = await draw("Song search");
    expect(others).toEqual([]);
    expect(recordsOf(songs).map((row) => Object.entries(row))).toEqual([
      [["Measure", "What people wait for"], ["p50", "410ms"], ["p90", "720ms"], ["p95", "940ms"], ["p99", "1.3s"], ["Target", "1.0s"], ["Successful", "210"], ["Failure rate", "1.4%"]],
      [["Measure", "Server’s part"], ["p50", "180ms"], ["p90", "260ms"], ["p95", "330ms"], ["p99", "470ms"], ["Target", ""], ["Successful", "208"], ["Failure rate", "0%"]],
    ]);
    for (const tags of cellTags(songs)) expect(tags).toEqual(["th row", ...Array(7).fill("td")]);
  });

  it("breaks the previews down by provider, with no target", async () => {
    const [measures, providers, ...others] = await draw("Previews");
    expect(others).toEqual([]);
    expect(recordsOf(measures).map((row) => [row.Measure, row.Target])).toEqual([["What people wait for", "1.5s"], ["Server (Deezer only)", ""]]);
    expect(headingsOf(providers)).toEqual(["Provider", "p50", "p90", "p95", "p99", "Successful", "Failure rate"]);
    expect(recordsOf(providers)).toEqual([
      { Provider: "Apple", p50: "560ms", p90: "1.2s", p95: "1.5s", p99: "2.1s", Successful: "50", "Failure rate": "0%" },
      { Provider: "Deezer", p50: "800ms", p90: "1.9s", p95: "2.3s", p99: "2.7s", Successful: "12", "Failure rate": "7.7%" },
      { Provider: "napster", p50: "610ms", p90: "611ms", p95: "612ms", p99: "613ms", Successful: "1", "Failure rate": "0%" },
      { Provider: "No provider recorded", p50: "–", p90: "–", p95: "–", p99: "–", Successful: "0", "Failure rate": "100%" },
    ]);
    for (const tags of cellTags(providers)) expect(tags).toEqual(["th row", ...Array(6).fill("td")]);
  });

  it("breaks the page loads down by page, and lists the paints", async () => {
    const [measures, pages] = await draw("Page loads");
    expect(recordsOf(measures)).toEqual([
      { Measure: "Largest paint", p50: "900ms", p90: "1.9s", p95: "2.2s", p99: "2.5s", Target: "2.5s", Successful: "12.9K", "Failure rate": "0%" },
      { Measure: "Time to first byte", p50: "120ms", p90: "200ms", p95: "260ms", p99: "400ms", Target: "", Successful: "60", "Failure rate": "25%" },
      { Measure: "First paint", p50: "–", p90: "–", p95: "–", p99: "–", Target: "", Successful: "0", "Failure rate": "100%" },
    ]);
    expect(recordsOf(pages)).toEqual([
      { Page: "/feed", p50: "950ms", p90: "2.0s", p95: "2.3s", p99: "2.5s", Successful: "700", "Failure rate": "0%" },
      { Page: "Not recorded", p50: "870ms", p90: "1.5s", p95: "2.1s", p99: "2.4s", Successful: "200", "Failure rate": "20%" },
    ]);
  });

  it("has no tables for an area with no timings, only a line saying so", async () => {
    database.answers(PERFORMANCE);
    const friends = section(await drawPage(PerformancePage), "Friend search");
    expect(visibleTables(friends)).toEqual([]);
    expect(wordsOf(friends)).toContain("No timings in this period.");
  });
});

describe("the Overview's 'Picks by join week' table", () => {
  it("shades each share by its size, and leaves the weeks still to come blank and unshaded", async () => {
    database.answers(OVERVIEW);
    const [table] = visibleTables(section(await drawPage(OverviewPage), "Picks by join week"));
    const shade = (strength: string) => `background-color:color-mix(in srgb, var(--color-admin-series-1) ${strength}%, transparent)`;
    expect(headingsOf(table)).toEqual(["First reveal", "Accounts", "Week 1", "Week 2", "Week 3"]);
    expect(rowsOf(table).slice(1).map((cells) => cells.map((cell) => [wordsOf(cell), cell.attributes.style]))).toEqual([
      [["13 Dec", undefined], ["4", undefined], ["25%", shade("13.8")], ["", undefined], ["", undefined]],
      [["29 Nov", undefined], ["6", undefined], ["67%", shade("36.7")], ["0%", shade("0.0")], ["83%", shade("45.8")]],
    ]);
  });
});
