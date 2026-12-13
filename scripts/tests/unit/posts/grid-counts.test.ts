// The likes, listens and comments on each cover in a profile's grid of picks
// (src/features/posts/grid-counts.tsx): icons along the bottom, zeros hidden,
// and the same words for screen readers.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GridCounts, gridCountsLabel, gridStats } from "@/features/posts/grid-counts";

const render = (counts: Parameters<typeof GridCounts>[0]["counts"]) =>
  renderToStaticMarkup(createElement(GridCounts, { counts }));

describe("which counts show", () => {
  it("shows likes, listens and comments, in that order", () => {
    expect(gridStats({ likes: 4, listeners: 7, comments: 2 })).toEqual([
      { kind: "likes", count: 4 },
      { kind: "listens", count: 7 },
      { kind: "comments", count: 2 },
    ]);
  });

  it("hides any count of 0", () => {
    expect(gridStats({ likes: 0, listeners: 3, comments: 0 })).toEqual([{ kind: "listens", count: 3 }]);
  });

  it("shows nothing when the counts are missing or all 0", () => {
    expect(gridStats(undefined)).toEqual([]);
    expect(gridStats({ likes: 0, listeners: 0, comments: 0 })).toEqual([]);
  });
});

describe("the words for screen readers", () => {
  it("says each count, singular or plural", () => {
    expect(gridCountsLabel({ likes: 1, listeners: 7, comments: 1 })).toBe("1 like, 7 listens, 1 comment");
    expect(gridCountsLabel({ likes: 4, listeners: 1, comments: 2 })).toBe("4 likes, 1 listen, 2 comments");
  });

  it("leaves out zeros, and is empty with nothing to say", () => {
    expect(gridCountsLabel({ likes: 0, listeners: 0, comments: 3 })).toBe("3 comments");
    expect(gridCountsLabel(undefined)).toBe("");
  });
});

describe("the strip on the cover", () => {
  it("draws one icon and number per count above 0", () => {
    const html = render({ likes: 12, listeners: 0, comments: 5 });
    expect(html).toContain('data-stat="likes"');
    expect(html).toContain('data-stat="comments"');
    expect(html).not.toContain('data-stat="listens"');
    expect(html).toContain(">12<");
    expect(html).toContain(">5<");
    expect(html.match(/<svg/g)).toHaveLength(2);
  });

  it("is hidden from screen readers (the link says it instead)", () => {
    expect(render({ likes: 1, listeners: 1, comments: 1 })).toMatch(/^<span aria-hidden="true"/);
  });

  it("isn't drawn at all with nothing to show", () => {
    expect(render({ likes: 0, listeners: 0, comments: 0 })).toBe("");
    expect(render(undefined)).toBe("");
  });
});
