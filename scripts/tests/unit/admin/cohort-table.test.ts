// The Overview's cohort table (CohortTable in
// src/features/admin/cohort-table.tsx): one row per join week with how many
// accounts joined and the share of them who picked in each week since,
// shaded by share, scrolling sideways with the join week staying in view.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CohortTable } from "@/features/admin/cohort-table";
import type { CohortRow } from "@/features/admin/retention";
import { textOf, visible } from "./markup";

const reveal = (day: string) => Date.parse(`${day}T03:00:00.000Z`);
const draw = (cohorts: CohortRow[]) => renderToStaticMarkup(createElement(CohortTable, { cohorts }));

const COHORTS: CohortRow[] = [
  { firstRevealAt: reveal("2026-12-20"), accounts: 7, picked: [2] },
  { firstRevealAt: reveal("2026-12-13"), accounts: 3, picked: [3, 0] },
  { firstRevealAt: reveal("2026-11-29"), accounts: 8, picked: [5, 4, 1, 8] },
];

// Each table row's cells, as their HTML.
const rows = (markup: string) =>
  [...visible(markup).matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map(([row]) => [...row.matchAll(/<(t[hd])[\s>][\s\S]*?<\/\1>/g)].map(([cell]) => cell));
const wordsOf = (markup: string) => rows(markup).map((cells) => cells.map(textOf));

// How strongly a cell is shaded: the opacity of its colour, from 0 to 1,
// however it's written (Tailwind's bg-name/40, opacity, rgb(… / 0.4), rgba()
// or color-mix() with a percentage). A series colour with none is at full strength.
function shade(cell: string): number {
  const found = [
    ...(/\bbg-admin-series-\d+(?![\w/-])/.test(cell) ? [1] : []),
    ...[...cell.matchAll(/\bbg-[a-z][\w-]*\/\[?([\d.]+)(%?)\]?/g)].map(([, value, percent]) => (percent || Number(value) > 1 ? Number(value) / 100 : Number(value))),
    ...[...cell.matchAll(/opacity:\s*([\d.]+)/g)].map(([, value]) => Number(value)),
    ...[...cell.matchAll(/\/\s*([\d.]+)(%?)\s*\)/g)].map(([, value, percent]) => (percent ? Number(value) / 100 : Number(value))),
    ...[...cell.matchAll(/rgba\([^)]*,\s*([\d.]+)\s*\)/g)].map(([, value]) => Number(value)),
    ...[...cell.matchAll(/color-mix\([^%]*?([\d.]+)%/g)].map(([, value]) => Number(value) / 100),
  ];
  return Math.max(0, ...found);
}

describe("the cohort table", () => {
  it("is a real table headed Week 1, Week 2… for as many weeks as the oldest join week has", () => {
    const markup = draw(COHORTS);
    expect(markup).toMatch(/<table[\s>]/);
    expect(wordsOf(markup)[0]?.slice(2)).toEqual(["Week 1", "Week 2", "Week 3", "Week 4"]);
  });

  it("has a row per join week, newest first, labelled by its first reveal, with how many joined", () => {
    const body = wordsOf(draw(COHORTS)).slice(1);
    expect(body.map((cells) => cells.slice(0, 2))).toEqual([
      ["20 Dec", "7"],
      ["13 Dec", "3"],
      ["29 Nov", "8"],
    ]);
  });

  it("writes the whole-number share who picked in each week, 0% for a revealed week nobody picked in", () => {
    const body = wordsOf(draw(COHORTS)).slice(1);
    expect(body.map((cells) => cells.slice(2).filter(Boolean))).toEqual([["29%"], ["100%", "0%"], ["63%", "50%", "13%", "100%"]]);
  });

  it("leaves weeks that haven't been revealed yet for a row blank, not 0%", () => {
    const [, newest, middle] = wordsOf(draw(COHORTS));
    expect([1, 2, 3].map((week) => newest?.[2 + week] ?? "")).toEqual(["", "", ""]);
    expect([2, 3].map((week) => middle?.[2 + week] ?? "")).toEqual(["", ""]);
    // The weeks that have been revealed are written.
    expect([newest?.[2], middle?.[3]]).toEqual(["29%", "0%"]);
  });

  it("shades higher shares more strongly", () => {
    const [, cells = []] = rows(draw([{ firstRevealAt: reveal("2026-11-29"), accounts: 10, picked: [1, 5, 10] }]));
    const [low, middle, high] = cells.slice(2).map(shade);
    expect(low ?? 1, "10% against 50%").toBeLessThan(middle ?? 0);
    expect(middle ?? 1, "50% against 100%").toBeLessThan(high ?? 0);
  });

  it("scrolls sideways inside its panel, with the join week staying in view", () => {
    const markup = draw(COHORTS);
    expect(markup).toMatch(/class="[^"]*\boverflow-x-(auto|scroll)\b[^"]*"[\s\S]*<table/);
    const joinWeeks = rows(markup).slice(1).map((cells) => cells[0]?.match(/^<[^>]*>/)?.[0] ?? "");
    expect(joinWeeks).toHaveLength(3);
    for (const cell of joinWeeks) {
      expect(cell).toMatch(/\bsticky\b/);
      expect(cell).toMatch(/\b(left|start)-0\b/);
    }
  });

  it("says 'No join weeks yet', with no table, when there are none", () => {
    const markup = draw([]);
    expect(textOf(markup)).toContain("No join weeks yet");
    expect(markup).not.toContain("<table");
  });
});
