// Listen counts on posts: the small pill in a post's header saying how many
// different people have played its 30-second preview in Radia
// (src/features/posts/listen-counts.ts), where PostCard draws it, and the
// post's ID going to its preview button (so a play records a listen).
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PostCard, type Post } from "@/features/posts/card";
import { listenPillLabel } from "@/features/posts/listen-counts";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/feed" }));
// The preview button, swapped for a marker showing which pick ID it was given.
vi.mock("@/features/pick/preview-button", () => ({
  PreviewButton: ({ pickId }: { pickId?: string }) => createElement("span", { "data-test-preview-pick": pickId ?? "(none)" }),
}));

describe("the listen pill's words", () => {
  it("says '1 listen' for one listener", () => {
    expect(listenPillLabel(1)).toBe("1 listen");
  });

  it("says 'N listens' from 2 up", () => {
    expect(listenPillLabel(2)).toBe("2 listens");
    expect(listenPillLabel(4)).toBe("4 listens");
    expect(listenPillLabel(37)).toBe("37 listens");
  });

  it("gives big numbers in full, with no cap or abbreviation", () => {
    expect(listenPillLabel(1234)).toBe("1234 listens");
    expect(listenPillLabel(1000000)).toBe("1000000 listens");
  });

  it("gives no words below 1", () => {
    expect(listenPillLabel(0)).toBeNull();
    expect(listenPillLabel(-1)).toBeNull();
  });

  it("gives no words when the count is missing", () => {
    expect(listenPillLabel(null)).toBeNull();
    expect(listenPillLabel(undefined)).toBeNull();
  });
});

const POST_ID = "33333333-3333-4333-8333-333333333333";
const AUTHOR_ID = "22222222-2222-4222-8222-222222222222";

const post = (changes: Partial<Post> = {}): Post => ({
  id: POST_ID,
  authorId: AUTHOR_ID,
  authorName: "Sam",
  authorPhoto: null,
  isYou: false,
  trackName: "HUMBLE.",
  artistName: "Kendrick Lamar",
  albumName: "DAMN.",
  albumArtUrl: null,
  spotifyUrl: "https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS",
  caption: "On repeat",
  ...changes,
});

const render = (changes: Partial<Post> = {}) => renderToStaticMarkup(createElement(PostCard, { post: post(changes) }));

const GROUPS = [{ id: "44444444-4444-4444-8444-444444444444", name: "Housemates", colour: "mint" }];

// The element carrying data-listens: where it starts, its value, its whole
// markup and its text (tags stripped).
function pillOf(markup: string) {
  const attribute = markup.match(/data-listens="([^"]*)"/);
  if (!attribute || attribute.index === undefined) return null;
  const start = markup.lastIndexOf("<", attribute.index);
  const tag = markup.slice(start + 1).match(/^[a-zA-Z0-9-]+/)![0];
  // Walk forward to the matching closing tag, counting nested ones of the same name.
  const tags = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*?(/?)>`, "g");
  tags.lastIndex = start;
  let depth = 0;
  let end = markup.length;
  for (let found = tags.exec(markup); found; found = tags.exec(markup)) {
    if (found[2] === "/") {
      if (depth === 0) {
        end = found.index + found[0].length;
        break;
      }
      continue;
    }
    depth += found[1] === "/" ? -1 : 1;
    if (depth === 0) {
      end = found.index + found[0].length;
      break;
    }
  }
  const outer = markup.slice(start, end);
  const opening = outer.slice(0, outer.indexOf(">") + 1);
  return {
    index: start,
    value: attribute[1],
    outer,
    className: opening.match(/class="([^"]*)"/)?.[1] ?? "",
    text: outer.replace(/<[^>]*>/g, "").trim(),
  };
}

describe("a post card's listen pill", () => {
  it("is drawn with data-listens and its words, e.g. '4 listens'", () => {
    const pill = pillOf(render({ listeners: 4 }));
    expect(pill).toMatchObject({ value: "4", text: "4 listens" });
  });

  it("says '1 listen' for one listener", () => {
    const pill = pillOf(render({ listeners: 1 }));
    expect(pill).toMatchObject({ value: "1", text: "1 listen" });
  });

  it("gives the number in full, e.g. '1234 listens'", () => {
    const pill = pillOf(render({ listeners: 1234 }));
    expect(pill).toMatchObject({ value: "1234", text: "1234 listens" });
  });

  it("is drawn only once, inside the header", () => {
    const markup = render({ listeners: 3, streak: 4, groups: GROUPS });
    expect(markup.match(/data-listens=/g)).toHaveLength(1);
    const pill = pillOf(markup);
    expect(pill).not.toBeNull();
    expect(pill!.index).toBeGreaterThan(markup.indexOf("<header"));
    expect(pill!.index).toBeLessThan(markup.indexOf("</header>"));
  });

  it("sits right after the streak flame and before the group tags", () => {
    const markup = render({ listeners: 3, streak: 4, groups: GROUPS });
    const pill = pillOf(markup);
    const flame = markup.indexOf("data-streak=");
    const tag = markup.indexOf("data-group-tag=");
    expect(pill).not.toBeNull();
    expect(flame).toBeGreaterThan(-1);
    expect(tag).toBeGreaterThan(-1);
    expect(pill!.index).toBeGreaterThan(flame);
    expect(pill!.index).toBeLessThan(tag);
  });

  it("sits after the streak flame and before the 'You' tag on your own post", () => {
    const markup = render({ listeners: 2, streak: 6, isYou: true });
    const pill = pillOf(markup);
    const flame = markup.indexOf("data-streak=");
    const you = markup.indexOf(">You<");
    expect(pill).not.toBeNull();
    expect(flame).toBeGreaterThan(-1);
    expect(you).toBeGreaterThan(-1);
    expect(pill!.index).toBeGreaterThan(flame);
    expect(pill!.index).toBeLessThan(you);
  });

  it("sits right after the name when there's no flame, before the group tags", () => {
    for (const streak of [undefined, 0, 1]) {
      const markup = render({ listeners: 5, streak, groups: GROUPS });
      const pill = pillOf(markup);
      const name = markup.indexOf(">Sam<");
      const tag = markup.indexOf("data-group-tag=");
      expect(markup).not.toContain("data-streak=");
      expect(pill).not.toBeNull();
      expect(name).toBeGreaterThan(-1);
      expect(pill!.index).toBeGreaterThan(name);
      expect(pill!.index).toBeLessThan(tag);
    }
  });

  it("sits right after the name when there's no flame, before the 'You' tag on your own post", () => {
    const markup = render({ listeners: 1, isYou: true });
    const pill = pillOf(markup);
    expect(pill).not.toBeNull();
    expect(pill!.index).toBeGreaterThan(markup.indexOf(">Sam<"));
    expect(pill!.index).toBeLessThan(markup.indexOf(">You<"));
  });

  it("isn't drawn at 0 listeners or when the count is missing, leaving the card exactly as it is without it", () => {
    for (const changes of [{ streak: 4, groups: GROUPS }, { isYou: true, streak: 3 }, {}]) {
      const without = render(changes);
      expect(without).not.toContain("data-listens");
      expect(without).not.toMatch(/\blistens?\b/);
      expect(render({ ...changes, listeners: 0 })).toBe(without);
      expect(render({ ...changes, listeners: undefined })).toBe(without);
      // ...while a count of 1 or more adds the pill.
      const withPill = render({ ...changes, listeners: 2 });
      expect(withPill).not.toBe(without);
      expect(pillOf(withPill)).toMatchObject({ value: "2", text: "2 listens" });
    }
  });

  it("sits inside the link to the poster's profile and does nothing of its own", () => {
    const markup = render({ listeners: 3, streak: 4 });
    const pill = pillOf(markup);
    expect(pill).not.toBeNull();
    const link = markup.lastIndexOf(`<a href="/people/${AUTHOR_ID}"`, pill!.index);
    expect(link).toBeGreaterThan(-1);
    expect(markup.indexOf("</a>", link)).toBeGreaterThan(pill!.index);
    expect(pill!.outer).not.toMatch(/<(a|button)[\s>]/);
    expect(pill!.outer.slice(1)).not.toMatch(/^(a|button)[\s>]/);
  });

  it("uses quiet, neutral colours: not lilac, rose or jade", () => {
    const pill = pillOf(render({ listeners: 3, streak: 4 }));
    expect(pill).not.toBeNull();
    expect(pill!.className).not.toBe("");
    expect(pill!.outer).not.toMatch(/lilac|rose|jade|#5FD3A0/i);
  });
});

describe("a post card's preview button", () => {
  it("is given the post's ID, so a fresh play records a listen", () => {
    const markup = render({ previewSources: ["https://audio.example/preview.m4a"] });
    expect(markup).toContain(`data-test-preview-pick="${POST_ID}"`);
  });
});
