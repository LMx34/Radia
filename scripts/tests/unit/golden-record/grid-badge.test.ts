// The small gold record on a cover in a profile's grid
// (src/features/golden-record/grid-badge.tsx).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoldenGridBadge } from "@/features/golden-record/grid-badge";
import { all, hasClass, parse, wordsOf, type Node } from "../admin/outline";

const badge = (count: number | undefined): Node => parse(renderToStaticMarkup(createElement(GoldenGridBadge, { count })));
const pictures = (node: Node) => all(node, (one) => one.tag === "svg" || one.tag === "img").length;

describe("the gold record on a cover", () => {
  it("shows on its own for one golden record", () => {
    expect(pictures(badge(1))).toBeGreaterThan(0);
    expect(wordsOf(badge(1))).toBe("");
  });

  it("has the number beside it from two up", () => {
    expect(pictures(badge(2))).toBeGreaterThan(0);
    expect(wordsOf(badge(2))).toBe("2");
    expect(wordsOf(badge(14))).toBe("14");
  });

  it("isn't drawn with none, or when the count couldn't be loaded", () => {
    expect([1, 0, undefined].map((count) => pictures(badge(count)) > 0)).toEqual([true, false, false]);
    expect([renderToStaticMarkup(createElement(GoldenGridBadge, { count: 0 })), renderToStaticMarkup(createElement(GoldenGridBadge, { count: undefined }))]).toEqual(["", ""]);
  });

  it("sits in the cover's top-right corner, hidden from screen readers (the link says it instead)", () => {
    const [outer] = badge(3).children as Node[];
    expect(outer?.attributes["aria-hidden"]).toBe("true");
    expect(hasClass(outer!, "absolute")).toBe(true);
    const classes = (outer!.attributes.class ?? "").split(" ");
    expect(classes.some((one) => /^top-/.test(one)) && classes.some((one) => /^right-/.test(one))).toBe(true);
  });
});
