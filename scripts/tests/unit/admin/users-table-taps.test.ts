// Tapping around the Users table (UsersView): every heading sorts by its own
// column, with aria-sort on that one only, and the filters, "Clear filters"
// and "Showing N of M" work as they did. There's no browser here, so React's
// hooks are the stand-ins from ../posts/hooks-kit.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sortUsers, type AdminUserRow, type UserSortColumn } from "@/features/admin/users-table";
import { event, render, resetHooks, type Found } from "../posts/hooks-kit";
import { all, hasClass, parse, rowsOf, wordsOf } from "./outline";

vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("../posts/hooks-kit");
  return withTestHooks(await importOriginal<typeof import("react")>());
});

const { UsersView } = await import("@/features/admin/users-view");

beforeEach(() => resetHooks());

const COLUMNS: [heading: string, column: UserSortColumn][] = [
  ["Name", "name"],
  ["Sign-up", "signUpMethod"],
  ["Joined", "createdAt"],
  ["Last seen", "lastSeenAt"],
  ["Activity score", "activityScore"],
  ["Visits (7 days)", "visits7d"],
  ["Visits (30 days)", "visits30d"],
  ["Friends", "friends"],
  ["Groups", "groups"],
  ["Picks", "picks"],
  ["Pick rate", "pickRate"],
  ["Last 4 reveals", "lastFour"],
  ["Streak", "streak"],
  ["First reveal", "firstReveal"],
  ["Reveals opened", "revealOpenRate"],
  ["Likes", "likes"],
  ["Comments", "comments"],
  ["Golden records given", "goldenGiven"],
  ["Golden records received", "goldenReceived"],
  ["Playbacks", "playbacks"],
  ["Spotify opens", "spotifyOpens"],
  ["Mix answers", "mixAnswers"],
  ["Mix previews", "mixListens"],
];

// Seven people whose order is different in every column that can hold seven
// values: in column c, person p has (p × a + b) mod 7, with its own a and b.
const NAMES = ["Dee", "Ana", "Gus", "Bo", "Eve", "Cy", "Flo"];
const PEOPLE = NAMES.map((name, p): AdminUserRow => {
  const value = (a: number, b: number) => (p * a + b) % 7;
  const day = (number: number) => `2026-12-0${number + 1}T02:00:00.000Z`;
  return {
    id: `id-${p}`,
    name,
    signUpMethod: p % 3 === 0 ? "google" : "email",
    createdAt: day(value(1, 2)),
    lastSeenAt: p === 6 ? null : day(value(2, 1)),
    activityScore: value(3, 0) * 10,
    visits7d: value(4, 0),
    visits30d: value(5, 0),
    friends: value(6, 0),
    groups: value(1, 4),
    picks: value(2, 3),
    likes: value(3, 2),
    comments: value(4, 3),
    goldenGiven: value(5, 5),
    goldenReceived: value(6, 2),
    playbacks: value(5, 2),
    spotifyOpens: value(6, 3),
    mixAnswers: value(1, 5),
    mixListens: value(2, 5),
    pickRate: p === 1 ? null : value(3, 4) * 12,
    lastFour: p === 2 ? null : { picked: value(4, 5) % 5, reveals: 4 },
    streak: p === 3 ? null : value(5, 4),
    firstReveal: p === 4 ? null : p % 2 ? "picked" : "missed",
    revealOpenRate: p === 5 ? null : value(6, 5) * 9,
    revealsSincePick: p === 0 ? null : p,
  };
});

function open(users: AdminUserRow[]) {
  const view = render(createElement(UsersView, { users }), renderToStaticMarkup);
  const tree = () => parse(view.markup());
  const words = (found: Found) => wordsOf(parse(renderToStaticMarkup(found.props.children))).replace(/ ?[▲▼⇅]$/, "");
  const filter = (label: string) => {
    const [box] = view.all((found) => found.type === "label" && words(found).startsWith(label));
    expect(box, `a filter labelled ${label}`).toBeDefined();
    // The box or drop-down inside that label.
    const place = view.all((found) => found.type === "label").findIndex((found) => words(found).startsWith(label));
    return view.all((found) => found.type === "input" || found.type === "select")[place];
  };
  return {
    names: () => all(tree(), "tbody").flatMap(rowsOf).map((cells) => wordsOf(cells[0])),
    headings: () =>
      rowsOf(all(tree(), "thead")[0])[0].map((cell) => ({ words: wordsOf(cell).replace(/ [▲▼⇅]$/, ""), arrow: wordsOf(cell).at(-1), sort: cell.attributes["aria-sort"] })),
    hasButton: (label: string) => view.all((found) => found.type === "button" && words(found) === label).length > 0,
    tap: (label: string) => (view.find((found) => found.type === "button" && words(found) === label, `the ${label} button`).props.onClick as () => void)(),
    choose: (label: string, value: string) => (filter(label).props.onChange as (change: unknown) => void)(event({ target: { value }, currentTarget: { value } })),
    value: (label: string) => filter(label).props.value,
    count: () => wordsOf(all(tree(), (one) => one.attributes["aria-live"] === "polite")[0]),
    words: () => wordsOf(tree()),
    hasTable: () => all(tree(), "table").length > 0,
    mutedHeadings: () => all(all(tree(), "thead")[0], "button").filter((one) => hasClass(one, "text-admin-text-2")).length,
  };
}

describe("sorting the Users table by its headings", () => {
  const byColumn = (column: UserSortColumn, direction: "asc" | "desc") => sortUsers(PEOPLE, column, direction).map((user) => user.name);

  it.each(COLUMNS.filter(([, column]) => column !== "lastSeenAt"))("%s sorts by its own column, and the other way on the second tap", (heading, column) => {
    const table = open(PEOPLE);
    const first = column === "name" ? "asc" : "desc";
    for (const direction of [first, first === "asc" ? "desc" : "asc"] as const) {
      expect(table.headings().map(({ words }) => words)).toContain(heading);
      table.tap(heading);
      expect(table.names()).toEqual(byColumn(column, direction));
      expect(table.headings()).toEqual(
        COLUMNS.map(([words]) =>
          words === heading ? { words, arrow: direction === "asc" ? "▲" : "▼", sort: direction === "asc" ? "ascending" : "descending" } : { words, arrow: "⇅", sort: "none" },
        ),
      );
    }
  });

  it("starts with the most recently seen, so tapping Last seen turns it round", () => {
    const table = open(PEOPLE);
    expect(table.names()).toEqual(byColumn("lastSeenAt", "desc"));
    expect(table.headings().filter((heading) => heading.sort !== "none")).toEqual([{ words: "Last seen", arrow: "▼", sort: "descending" }]);
    table.tap("Last seen");
    expect(table.names()).toEqual(byColumn("lastSeenAt", "asc"));
    table.tap("Last seen");
    expect(table.names()).toEqual(byColumn("lastSeenAt", "desc"));
  });

  it("brightens only the heading it's sorted by", () => {
    const table = open(PEOPLE);
    table.tap("Friends");
    expect(table.mutedHeadings()).toBe(COLUMNS.length - 1);
  });

  it("starts a column from its own first direction after another, rather than carrying the last one over", () => {
    const table = open(PEOPLE);
    table.tap("Likes");
    table.tap("Likes");
    table.tap("Friends");
    expect(table.names()).toEqual(byColumn("friends", "desc"));
  });
});

describe("filtering the Users table", () => {
  const matching = (test: (user: AdminUserRow) => boolean) => PEOPLE.filter(test).map((user) => user.name).sort();

  it.each([
    ["Name", "e", (user: AdminUserRow) => /e/i.test(user.name)],
    ["Sign-up", "google", (user: AdminUserRow) => user.signUpMethod === "google"],
    ["Activity", "active-7d", (user: AdminUserRow) => user.visits7d > 0],
    ["Activity", "inactive-30d", (user: AdminUserRow) => user.visits30d === 0],
    ["Picks", "has-picked", (user: AdminUserRow) => user.picks > 0],
    ["Picks", "never-picked", (user: AdminUserRow) => user.picks === 0],
    ["Picks", "slipping", (user: AdminUserRow) => user.revealsSincePick !== null && user.revealsSincePick >= 2],
  ] as const)("%s: %s shows who matches, counts them, and can be cleared", (label, value, test) => {
    const table = open(PEOPLE);
    expect(table.count()).toBe("Showing 7 of 7");
    expect(table.hasButton("Clear filters")).toBe(false);
    const before = table.value(label);
    table.choose(label, value);
    const names = matching(test);
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThan(7);
    expect(table.names().sort()).toEqual(names);
    expect(table.count()).toBe(`Showing ${names.length} of 7`);
    table.tap("Clear filters");
    expect(table.value(label)).toBe(before);
    expect(table.count()).toBe("Showing 7 of 7");
    expect(table.hasButton("Clear filters")).toBe(false);
  });

  it("says no one matches instead of an empty table, and keeps the filters there to change", () => {
    const table = open(PEOPLE);
    table.choose("Name", "nobody at all");
    expect(table.hasTable()).toBe(false);
    expect(table.words()).toContain("No one matches these filters.");
    expect(table.count()).toBe("Showing 0 of 7");
    expect(table.hasButton("Clear filters")).toBe(true);
  });

  it("keeps the sorting while filters change", () => {
    const table = open(PEOPLE);
    table.tap("Friends");
    table.choose("Sign-up", "google");
    const google = PEOPLE.filter((user) => user.signUpMethod === "google");
    expect(table.names()).toEqual(sortUsers(google, "friends", "desc").map((user) => user.name));
    table.tap("Clear filters");
    expect(table.names()).toEqual(sortUsers(PEOPLE, "friends", "desc").map((user) => user.name));
  });
});
