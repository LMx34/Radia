// Shared by the usage heatmap's tests: reading "When people use Radia" in a
// drawn page, without fixing how it's built.
import { expect } from "vitest";
import { all, hasClass, rowsOf, wordsOf, type Node } from "./outline";

export const TITLE = "When people use Radia";
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const HOURS = [
  "12am", "1am", "2am", "3am", "4am", "5am", "6am", "7am", "8am", "9am", "10am", "11am",
  "12pm", "1pm", "2pm", "3pm", "4pm", "5pm", "6pm", "7pm", "8pm", "9pm", "10pm", "11pm",
];
// The dropdown's choices, in order, with each view's subtitle (before the
// period) and what it says instead of an empty table.
export const VIEWS = [
  {
    value: "visits",
    label: "Visits",
    counts: "Different people who opened Radia in each hour, Brisbane time",
    empty: "No visits recorded yet",
  },
  {
    value: "picks",
    label: "Song picks",
    counts: "Different people who first picked their song of the week in each hour, Brisbane time, revealed weeks only",
    empty: "No song picks in this period",
  },
  {
    value: "mix",
    label: "Midweek Mix picks",
    counts: "Different people who answered the Midweek Mix in each hour, Brisbane time",
    empty: "No Midweek Mix picks in this period",
  },
] as const;

const panels = (page: Node) => all(page, "section").filter((one) => wordsOf(all(one, "h2")[0] ?? "") === TITLE);

// The heatmap's panel. The test fails if there isn't exactly one.
export function heatmapPanel(page: Node): Node {
  const found = panels(page);
  expect(found, `panels titled "${TITLE}"`).toHaveLength(1);
  return found[0];
}

const leavingOut = (node: Node, test: (one: Node) => boolean): Node => ({
  ...node,
  children: node.children.flatMap((child): (Node | string)[] => (typeof child === "string" ? [child] : test(child) ? [] : [leavingOut(child, test)])),
});
// A node's words without what only screen readers get.
const seenWords = (node: Node) => wordsOf(leavingOut(node, (one) => hasClass(one, "sr-only")));

export type Heatmap = { days: string[]; rows: { hour: string; cells: Node[]; numbers: string[] }[] };

// The table under a node: its day headings (after the corner), then a row for
// each hour. The test fails if there isn't exactly one table.
export function readHeatmap(node: Node): Heatmap {
  const tables = all(node, "table");
  expect(tables, "tables").toHaveLength(1);
  const [headings, ...rows] = rowsOf(tables[0]);
  return {
    days: headings.slice(1).map(seenWords),
    rows: rows.map(([hour, ...cells]) => ({ hour: seenWords(hour), cells, numbers: cells.map(seenWords) })),
  };
}

// The panel's line under its title.
export const subtitleOf = (panel: Node) => wordsOf(all(panel, "p")[0] ?? "");

// What the panel says besides its title, subtitle and dropdown.
export function restOf(panel: Node): string {
  const subtitle = all(panel, "p")[0];
  return wordsOf(leavingOut(panel, (one) => one === subtitle || ["h2", "label", "select"].includes(one.tag)));
}

export type Dropdown = { name: string; options: { value: string; label: string }[]; chosen: string[] };

// The panel's dropdown: what a screen reader calls it, its options and which
// one is chosen. The test fails if there isn't exactly one.
export function readDropdown(panel: Node): Dropdown {
  const selects = all(panel, "select");
  expect(selects, "dropdowns").toHaveLength(1);
  const [select] = selects;
  const { id, "aria-label": label, "aria-labelledby": labelledBy } = select.attributes;
  const byId = (one: string) => wordsOf(all(panel, (node) => node.attributes.id === one)[0] ?? "");
  const labels = all(panel, "label").filter((one) => (id && one.attributes.for === id) || all(one, (node) => node === select).length > 0);
  const options = all(select, "option");
  return {
    name: labelledBy ? labelledBy.split(" ").map(byId).join(" ") : (label ?? wordsOf(labels[0] ?? "").replace(wordsOf(select), "").trim()),
    options: options.map((option) => ({ value: option.attributes.value, label: wordsOf(option) })),
    chosen: options.filter((option) => "selected" in option.attributes).map((option) => option.attributes.value),
  };
}

// The page with the heatmap's panel written as its words only, straight after
// whichever part of the page holds it, for comparing the rest of the page.
export function withPlainHeatmap(page: Node): Node {
  const [panel] = panels(page);
  if (!panel) return page;
  const holds = (node: Node) => node === panel || all(node, (one) => one === panel).length > 0;
  const without = (node: Node): Node => ({
    ...node,
    children: node.children.flatMap((child): (Node | string)[] => {
      if (typeof child === "string" || !holds(child)) return [child];
      const rest = child === panel ? null : without(child);
      return rest?.children.length ? [rest] : [];
    }),
  });
  const line = (tag: string, words: string): Node => ({ tag, attributes: {}, children: [words] });
  const [table] = all(panel, "table");
  // Each hour with its numbers, and the days without the corner before them.
  const rows = table ? rowsOf(table).map((cells) => line("tr", cells.map(seenWords).slice(HOURS.includes(seenWords(cells[0])) ? 0 : 1).join(" "))) : [];
  const body: Node = table ? { tag: "table", attributes: {}, children: rows } : line("p", restOf(panel));
  const dropdowns = all(panel, "select").map((select) => line("select", all(select, "option").map(wordsOf).join(" | ")));
  const plain: Node = { tag: "section", attributes: {}, children: [line("h2", TITLE), line("p", subtitleOf(panel)), ...dropdowns, body] };
  return {
    ...page,
    children: page.children.flatMap((child) => {
      if (typeof child === "string" || !holds(child)) return [child];
      return [...without({ ...page, children: [child] }).children, plain];
    }),
  };
}

// The classes and styles on a cell and everything in it.
export const looksOf = (cell: Node) =>
  [cell, ...all(cell, () => true)].map((one) => `${one.attributes.class ?? ""} ${one.attributes.style ?? ""}`).join(" ");

// How strongly a cell is shaded: the opacity of its colour, from 0 to 1,
// however it's written (Tailwind's bg-name/40, opacity, rgb(… / 0.4), rgba()
// or color-mix() with a percentage). A series colour with none is at full strength.
export function shadeOf(cell: Node): number {
  const looks = looksOf(cell);
  const share = (value: string, percent: string) => (percent ? Number(value) / 100 : Number(value));
  const found = [
    ...(/(?<![\w:-])bg-admin-series-\d+(?![\w/-])/.test(looks) && !/opacity/.test(looks) ? [1] : []),
    ...[...looks.matchAll(/(?<![\w:-])bg-[a-z][\w-]*\/(\[?)([\d.]+)(%?)\]?/g)].map(([, exact, value, percent]) => (exact ? share(value, percent) : Number(value) / 100)),
    ...[...looks.matchAll(/(?<![\w-])opacity:\s*([\d.]+)/g)].map(([, value]) => Number(value)),
    ...[...looks.matchAll(/\/\s*([\d.]+)(%?)\s*\)/g)].map(([, value, percent]) => share(value, percent)),
    ...[...looks.matchAll(/rgba\([^)]*,\s*([\d.]+)\s*\)/g)].map(([, value]) => Number(value)),
    ...[...looks.matchAll(/color-mix\([^%]*?([\d.]+)%/g)].map(([, value]) => Number(value) / 100),
  ];
  return Math.max(0, ...found);
}
