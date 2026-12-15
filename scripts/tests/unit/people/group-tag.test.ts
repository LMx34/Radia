// The small coloured group tag (src/features/people/group-tag.tsx) on Feed
// posts and profiles: it shows the group's streak after the name, as a flame
// and the number, when the streak is 2 or more, and looks just as before
// otherwise.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GroupTag } from "@/features/people/group-tag";
import type { GroupSummary } from "@/features/people/groups";

const group = (changes: Partial<GroupSummary> = {}): GroupSummary => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Sunday Club",
  colour: "mint",
  ...changes,
});

const render = (changes: Partial<GroupSummary> = {}) => renderToStaticMarkup(createElement(GroupTag, { group: group(changes) }));

// The element marked data-group-streak: its value and what's inside it, if
// there is one.
const streakPart = (markup: string) => {
  const open = /<(\w+)[^>]*data-group-streak="([^"]*)"[^>]*>/.exec(markup);
  if (!open) return null;
  const tag = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, "g");
  tag.lastIndex = open.index;
  let depth = 0;
  for (let match = tag.exec(markup); match; match = tag.exec(markup)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return { value: open[2], inner: markup.slice(open.index + open[0].length, match.index) };
  }
  return { value: open[2], inner: "" };
};

describe("a group tag's streak", () => {
  for (const streak of [2, 4, 12]) {
    it(`shows a streak of ${streak} inside the tag, after the name`, () => {
      const markup = render({ streak });
      const part = streakPart(markup);
      expect(part?.value).toBe(String(streak));
      expect(part?.inner).toContain(String(streak));
      expect(markup).toContain("Sunday Club");
      expect(markup.indexOf("Sunday Club")).toBeLessThan(markup.indexOf("data-group-streak"));
    });

    it(`has screen readers hear a streak of ${streak} as "${streak}-week group streak"`, () => {
      expect(streakPart(render({ streak }))?.inner).toContain(`${streak}-week group streak`);
    });
  }

  it("keeps the streak inside the tag itself", () => {
    const markup = render({ streak: 4 });
    const tagOpen = /<span[^>]*data-group-tag="Sunday Club"[^>]*>/.exec(markup);
    expect(tagOpen).not.toBeNull();
    // The tag is the outermost element, so the streak sits within it.
    expect(markup.startsWith(tagOpen?.[0] ?? "-")).toBe(true);
    expect(markup.indexOf("data-group-streak")).toBeGreaterThan(markup.indexOf("data-group-tag"));
  });

  it("shows exactly 2, which is the smallest streak shown", () => {
    expect(streakPart(render({ streak: 2 }))?.value).toBe("2");
  });

  for (const [label, streak] of [
    ["no streak known", undefined],
    ["a streak of 0", 0],
    ["a streak of 1", 1],
  ] as const) {
    it(`shows nothing extra for ${label}, just the name (unlike a streak of 2)`, () => {
      const markup = render({ streak });
      expect(markup).toContain("Sunday Club");
      expect(markup).not.toContain("data-group-streak");
      expect(markup).not.toContain("group streak");
      expect(streakPart(render({ streak: 2 }))?.value).toBe("2");
    });
  }

  it("looks exactly the same with a streak of 0 or 1 as with none, and changes only from 2", () => {
    const plain = render();
    expect(plain).toContain("Sunday Club");
    expect(render({ streak: 0 })).toBe(plain);
    expect(render({ streak: 1 })).toBe(plain);
    expect(render({ streak: 2 })).not.toBe(plain);
  });
});
