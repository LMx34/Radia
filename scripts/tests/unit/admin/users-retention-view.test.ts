// The Users table's retention columns on screen
// (src/features/admin/users-view.tsx): where they sit, what each cell says,
// sorting by clicking their headings, and the Picks filter's "Slipping".
// There's no browser here, so React's hooks are the stand-ins from
// ../posts/hooks-kit, which keep the table's state between taps.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminUserRow } from "@/features/admin/users-table";
import { event, render, resetHooks, textOf, type Found } from "../posts/hooks-kit";

vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("../posts/hooks-kit");
  return withTestHooks(await importOriginal<typeof import("react")>());
});

const { UsersView } = await import("@/features/admin/users-view");

beforeEach(() => resetHooks());

const NEW_COLUMNS = ["Pick rate", "Last 4 reveals", "Streak", "First reveal", "Reveals opened"];

const person = (name: string, changes: Partial<AdminUserRow> = {}): AdminUserRow => ({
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
  mixAnswers: 0,
  mixListens: 0,
  pickRate: null,
  lastFour: null,
  streak: null,
  firstReveal: null,
  revealOpenRate: null,
  revealsSincePick: null,
  ...changes,
});

function open(users: AdminUserRow[]) {
  const view = render(createElement(UsersView, { users }), renderToStaticMarkup);
  const words = (found: Found) => textOf(found.props.children, renderToStaticMarkup).replace(/[▲▼⇅]/g, "").trim();
  const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/[▲▼⇅]/g, "").trim();
  const cellsOf = (html: string) => [...html.matchAll(/<t[hd][\s>][\s\S]*?<\/t[hd]>/g)].map((cell) => strip(cell[0]));
  const headings = () => cellsOf(view.markup().match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? "");
  const rows = () => [...(view.markup().match(/<tbody[\s\S]*?<\/tbody>/)?.[0] ?? "").matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map((row) => cellsOf(row[0]));
  const buttons = (label: string) => view.all((found) => found.type === "button" && words(found) === label);
  const picksFilter = () =>
    view.find((found) => found.type === "select" && textOf(found.props.children, renderToStaticMarkup).includes("Has picked"), "the Picks filter");
  const picksOptions = () => optionsIn(picksFilter().props.children);
  return {
    headings,
    names: () => rows().map((cells) => cells[0]),
    // What someone's row says under each of the new headings.
    cells: (name: string) => {
      const row = rows().find((cells) => cells[0] === name) ?? [];
      return NEW_COLUMNS.map((heading) => row[headings().indexOf(heading)]);
    },
    hasButton: (label: string) => buttons(label).length > 0,
    click: (label: string) => (buttons(label)[0]?.props.onClick as (() => void) | undefined)?.(),
    sorted: () =>
      view
        .all((found) => found.type === "th" && ["ascending", "descending"].includes(String(found.props["aria-sort"])))
        .map((found) => [words(found), found.props["aria-sort"]]),
    picksOptions: () => picksOptions().map((option) => option.label),
    choosePicks: (label: string) => {
      const value = picksOptions().find((option) => option.label === label)?.value;
      if (value !== undefined) change(picksFilter(), value);
    },
    picksValue: () => picksFilter().props.value,
    search: (value: string) => change(view.find((found) => found.type === "input", "the name search"), value),
  };
}

// The options of a <select>, from its (already drawn) children.
function optionsIn(node: unknown): { value: unknown; label: string }[] {
  if (Array.isArray(node)) return node.flatMap(optionsIn);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const { type, props } = node as { type: unknown; props: { value?: unknown; children?: unknown } };
  if (type === "option") return [{ value: props.value, label: textOf(props.children, renderToStaticMarkup) }];
  return optionsIn(props.children);
}

function change(found: Found, value: unknown) {
  (found.props.onChange as (change: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
}

describe("the retention columns", () => {
  it("sit in order between Picks and Likes, with every other column where it was", () => {
    expect(open([person("Ana")]).headings()).toEqual([
      "Name",
      "Sign-up",
      "Joined",
      "Last seen",
      "Activity score",
      "Visits (7 days)",
      "Visits (30 days)",
      "Friends",
      "Groups",
      "Picks",
      "Pick rate",
      "Last 4 reveals",
      "Streak",
      "First reveal",
      "Reveals opened",
      "Likes",
      "Comments",
      "Golden records given",
      "Golden records received",
      "Playbacks",
      "Spotify opens",
      "Mix answers",
      "Mix previews",
    ]);
  });

  it("show whole percentages, the last 4 as a fraction, the streak and the first reveal", () => {
    const table = open([
      person("Ana", { pickRate: (5 / 6) * 100, lastFour: { picked: 3, reveals: 4 }, streak: 6, firstReveal: "picked", revealOpenRate: (2 / 3) * 100 }),
      person("Bo", { pickRate: 50, lastFour: { picked: 1, reveals: 2 }, streak: 1, firstReveal: "missed", revealOpenRate: 100 }),
    ]);
    expect(table.cells("Ana")).toEqual(["83%", "3/4", "6", "Picked", "67%"]);
    expect(table.cells("Bo")).toEqual(["50%", "1/2", "1", "Missed", "100%"]);
  });

  it("round halves up, as the Overview does", () => {
    expect(open([person("Ana", { pickRate: 62.5, revealOpenRate: 12.5 })]).cells("Ana")).toEqual(["63%", "–", "–", "–", "13%"]);
  });

  it("show 0% and 0 for someone eligible who has never picked, and – only for the reveals they've opened", () => {
    const table = open([person("Ana", { pickRate: 0, lastFour: { picked: 0, reveals: 1 }, streak: 0, firstReveal: "missed" })]);
    expect(table.cells("Ana")).toEqual(["0%", "0/1", "0", "Missed", "–"]);
  });

  it("show 0% for someone who opened none of their tracked reveals", () => {
    const table = open([person("Ana", { pickRate: 100, lastFour: { picked: 1, reveals: 1 }, streak: 1, firstReveal: "picked", revealOpenRate: 0 })]);
    expect(table.cells("Ana")).toEqual(["100%", "1/1", "1", "Picked", "0%"]);
  });

  it("show – in all five for someone with nothing to measure yet", () => {
    expect(open([person("Ana")]).cells("Ana")).toEqual(["–", "–", "–", "–", "–"]);
  });
});

describe("sorting from a retention column's heading", () => {
  // Last seen puts them in the order Low, New, High to start with.
  const people = [
    person("High", {
      lastSeenAt: "2026-12-01T00:00:00.000Z",
      pickRate: 80,
      lastFour: { picked: 1, reveals: 1 },
      streak: 10,
      firstReveal: "picked",
      revealOpenRate: 90,
    }),
    person("Low", {
      lastSeenAt: "2026-12-20T00:00:00.000Z",
      pickRate: 9,
      lastFour: { picked: 3, reveals: 4 },
      streak: 2,
      firstReveal: "missed",
      revealOpenRate: 10,
    }),
    person("New", { lastSeenAt: "2026-12-10T00:00:00.000Z" }),
  ];

  it.each(NEW_COLUMNS)("%s sorts descending on the first click and ascending on the next, with – last both times", (heading) => {
    const table = open(people);
    expect(table.names()).toEqual(["Low", "New", "High"]);
    expect(table.hasButton(heading), `a ${heading} heading to click`).toBe(true);
    table.click(heading);
    expect(table.names()).toEqual(["High", "Low", "New"]);
    expect(table.sorted()).toEqual([[heading, "descending"]]);
    table.click(heading);
    expect(table.names()).toEqual(["Low", "High", "New"]);
    expect(table.sorted()).toEqual([[heading, "ascending"]]);
  });
});

describe("the Picks filter's Slipping", () => {
  const people = [
    person("Regular", { picks: 5, revealsSincePick: 0 }),
    person("Missed one", { picks: 4, revealsSincePick: 1 }),
    person("Slipping Sam", { picks: 3, revealsSincePick: 2 }),
    person("Slipping Alex", { picks: 1, revealsSincePick: 6 }),
    person("Never", { picks: 0 }),
  ];

  it("comes after the three options there were", () => {
    expect(open(people).picksOptions()).toEqual(["Any", "Has picked", "Never picked", "Slipping"]);
  });

  it("shows only people who are slipping, together with the other filters, until Clear filters resets it", () => {
    const table = open(people);
    expect(table.hasButton("Clear filters")).toBe(false);
    table.choosePicks("Slipping");
    expect(table.names().sort()).toEqual(["Slipping Alex", "Slipping Sam"]);
    table.search("sam");
    expect(table.names()).toEqual(["Slipping Sam"]);
    table.search("");
    expect(table.hasButton("Clear filters")).toBe(true);
    table.click("Clear filters");
    expect(table.names()).toHaveLength(people.length);
    expect(table.picksValue()).toBe("any");
  });
});
