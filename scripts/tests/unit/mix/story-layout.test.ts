// The Midweek Mix redesign (Lewis, 15 December 2026), rendered to markup:
// - each story (PlayerView in src/features/mix/player-view.tsx) is one
//   layout, with or without comments: the prompt card first, in full; the
//   progress bar and who answered; the cover, with the arrows beside it; the
//   song, Open in Spotify and, only when there are comments, "N comments"
//   under it; the caption with no quotation marks; a thin line; then the
//   comments, if any, and nothing at all if not. The comment box is pinned
//   under the story;
// - the pop-out fills the whole screen in the mix's own colours;
// - those colours are tokens, used only on the mix's own screens (not Home's
//   CD or the Feed's story bar, which sit on shared pages).
// How the story fits a phone's screen (the cover shrinking before the space
// round it, nothing scrolling without comments) is checked in a browser.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { AnswerDetails, LoadedRack, RackComment } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { MixPopout, swipeClosesFrom } from "@/features/mix/popout";
import { ART_FLOOR, STORY, STORY_HEIGHT } from "@/features/mix/story-sizes";
import { answerRow, COVER, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

const project = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const read = (path: string) => readFileSync(project(path), "utf8");

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", trackId: "T-MINE", createdAt: at(4), mine: true });
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2), albumArt: COVER });
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", trackId: "T-ALEX", createdAt: at(1), viewed: true });

const comment = (id: string, answerId: string, name: string, body: string, minute: number): RackComment => ({
  id,
  answerId,
  authorId: `user-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: at(minute),
  parentId: null,
  gif: null,
});
const ON_SAM = [
  comment("c1", SAM.id, "Riley", "no shot you picked this again", 5),
  comment("c2", SAM.id, "Casey", "the album art goes hard", 6),
  comment("c3", SAM.id, "Alex", "🤷‍♂️🤷‍♂️🤷‍♂️", 7),
];

const details = (caption: string | null, preview = true): Record<string, AnswerDetails> =>
  Object.fromEntries(
    [YOURS, SAM, ALEX].map((answer) => [
      answer.id,
      { caption, previewSources: preview ? ["https://example.com/preview.m4a"] : [], spotifyUrl: "https://open.spotify.com/track/x" },
    ]),
  );

// The stories, opened at one person's answer (yours first, then Sam, then Alex).
function storyAt(
  person: string,
  { comments = [] as RackComment[], caption = "it's just what he does" as string | null, prompt = PROMPT.prompt, preview = true } = {},
) {
  const mix: LoadedMix = { status: "ready", prompt: { ...PROMPT, prompt }, answer: answerRow(), answerers: [], now: WEDNESDAY_NOON };
  const rack: LoadedRack = { status: "ready", answers: [YOURS, SAM, ALEX], comments, likes: [], you: YOU, now: WEDNESDAY_NOON };
  const markup = renderToStaticMarkup(createElement(MixPanel, { mix, rack, details: details(caption, preview), person }));
  expect(markup.indexOf('data-part="player"'), "the stories are showing").toBeGreaterThan(-1);
  return markup;
}

const words = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// An element by its data-part: its opening tag and everything up to its
// matching closing tag.
function part(markup: string, name: string): { open: string; whole: string; start: number; end: number } | null {
  const start = markup.search(new RegExp(`<([a-z0-9]+)(?=[^>]*data-part="${name}")[^>]*>`));
  if (start < 0) return null;
  const tag = markup.slice(start).match(/^<([a-z0-9]+)/)?.[1] ?? "";
  const open = markup.slice(start, markup.indexOf(">", start) + 1);
  let depth = 0;
  const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  pattern.lastIndex = start;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) {
      const end = match.index + match[0].length;
      return { open, whole: markup.slice(start, end), start, end };
    }
  }
  return null;
}

const LONG_PROMPT =
  "A song you would play on a long drive through the hills at dusk, windows down, with the people you love most asleep in the back seat and nowhere you need to be until Monday";

describe("a story's layout", () => {
  it("starts with the prompt card, in full and never cut off, above the progress bar and who answered", () => {
    const markup = storyAt("user-sam", { prompt: LONG_PROMPT });
    const card = part(markup, "prompt");
    expect(card, "the prompt card").not.toBeNull();
    expect(markup.split('data-part="prompt"')).toHaveLength(2);
    expect(words(card?.whole ?? "")).toBe(`This week’s prompt ${LONG_PROMPT}`);
    expect(card?.whole).not.toMatch(/\b(truncate|line-clamp-\d)\b|text-ellipsis|clip-path/);
    const player = part(markup, "player");
    expect(card?.start).toBeGreaterThan(player?.start ?? Infinity);
    expect(card?.end).toBeLessThan(markup.indexOf('aria-label="Answer 2 of 3"'));
    expect(markup.indexOf('aria-label="Answer 2 of 3"')).toBeLessThan(markup.indexOf(">Sam<"));
  });

  it("has no strip of masking tape: the prompt is only on the card", () => {
    const markup = storyAt("user-sam");
    expect(words(markup).split(PROMPT.prompt)).toHaveLength(2);
    expect(markup).not.toMatch(/clip-path:polygon/);
  });

  it("shows the caption with no quotation marks, after the song and before the line", () => {
    const markup = storyAt("user-sam", { caption: "it's just what he does 🤷‍♂️" });
    const player = part(markup, "player")?.whole ?? "";
    const text = words(player);
    expect(text).toContain("it's just what he does 🤷‍♂️");
    expect(text).not.toMatch(/[“"‘']it's just what he does|does 🤷‍♂️[”"’']/);
    expect(player.indexOf("just what he does")).toBeGreaterThan(player.indexOf('data-action="spotify"'));
    expect(player.indexOf("just what he does")).toBeLessThan(player.indexOf("bg-mix-rule"));
  });

  it("ends the story with a thin line in the mix's rule colour", () => {
    const player = part(storyAt("user-sam"), "player")?.whole ?? "";
    const rule = player.match(/<div aria-hidden="true" class="([^"]*\bbg-mix-rule\b[^"]*)"><\/div><\/div>$/);
    expect(rule, "the line, last in the story").not.toBeNull();
    expect(rule?.[1].split(/\s+/)).toContain("h-px");
  });

  // On the cover, where the play button would be, so it takes no room in the
  // story: a story with no comments mustn't scroll because of it.
  it("says \"No preview for this one\" on the cover when there's no preview, taking no room in the story", () => {
    const markup = storyAt("user-sam", { preview: false });
    const stage = part(markup, "stage")?.whole ?? "";
    expect(words(stage)).toContain("No preview for this one");
    expect(words(markup).split("No preview for this one")).toHaveLength(2);
    expect(stage).not.toMatch(/aria-label="(Play|Pause|Mute|Unmute)/);
    expect(words(storyAt("user-sam"))).not.toContain("No preview");
  });

  it("keeps the arrows in the cover's row, so they move with the cover when the story scrolls", () => {
    const stage = part(storyAt("user-sam"), "stage")?.whole ?? "";
    expect(stage).toContain('alt="Album cover for');
    expect(stage).toContain('aria-label="Previous answer"');
    expect(stage).toContain('aria-label="Next answer"');
    expect(stage).not.toMatch(/\bfixed\b/);
  });

  it("fills the screen between the top bar and the comment box, whatever the comments", () => {
    for (const comments of [[], ON_SAM]) {
      const player = part(storyAt("user-sam", { comments }), "player");
      expect(player?.open).toMatch(/style="min-height:calc\((calc\()?100dvh/);
    }
  });

  // As in Lewis's mockups, the cover is the same size with or without
  // comments: "N comments" pushes what's below it down instead. The story
  // runs past the screen by what it adds, less what follows the caption, so
  // the caption still ends at the screen's edge.
  it("keeps the cover the same size with or without comments: the story runs on by what \"N comments\" adds", () => {
    const without = part(storyAt("user-sam"), "player")?.open ?? "";
    const withComments = part(storyAt("user-sam", { comments: ON_SAM }), "player")?.open ?? "";
    expect(without).toContain(`min-height:${STORY_HEIGHT}`);
    expect(withComments).toContain(`min-height:calc(${STORY_HEIGHT} + ${STORY.countRow}px)`);
    // The caption ends at most this far past the screen's edge: within its
    // own line spacing (15px words on 1.375 lines leave about 2.8px under them).
    expect(STORY.countRow - STORY.tail).toBeLessThanOrEqual(3);
  });

  it("has STORY.countRow and STORY.tail matching the story's own spacing", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM });
    const classes = (open = "") => open.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    const px = (names: string[], prefix: string) => {
      const name = names.find((each) => each.startsWith(prefix));
      const value = name?.slice(prefix.length) ?? "";
      if (value === "px") return 1;
      return value.startsWith("[") ? Number(value.slice(1, -3)) : Number(value) * 4;
    };
    const count = classes(part(markup, "comment-count")?.open);
    const song = classes(part(markup, "song")?.open);
    const player = classes(part(markup, "player")?.open);
    const spotify = markup.indexOf('data-action="spotify"');
    const column = classes(markup.slice(markup.lastIndexOf("<div", spotify), spotify));
    // The gap under Open in Spotify, the count's line and the song row's padding.
    expect(px(column, "gap-") + px(count, "leading-") + px(song, "pb-")).toBe(STORY.countRow);
    // The line's margin and height, and the story's bottom padding.
    const rule = classes(markup.match(/<div aria-hidden="true" class="[^"]*bg-mix-rule[^"]*">/)?.[0]);
    expect(px(rule, "mt-") + px(rule, "h-") + px(player, "pb-")).toBe(STORY.tail);
  });
});

describe("\"N comments\"", () => {
  it("says how many, in the mix's accent, right under Open in Spotify", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM });
    const count = part(markup, "comment-count");
    expect(count, "the count").not.toBeNull();
    expect(words(count?.whole ?? "")).toBe("3 comments");
    expect(count?.open).toMatch(/^<button type="button"/);
    expect(count?.open).toMatch(/\btext-mix-accent\b/);
    const spotify = markup.indexOf('data-action="spotify"');
    expect(spotify).toBeGreaterThan(-1);
    expect(count?.start).toBeGreaterThan(spotify);
    // In the same right-aligned column as the Spotify pill.
    const column = markup.lastIndexOf("<div", spotify);
    expect(markup.slice(column, spotify)).toMatch(/flex-col items-end/);
  });

  it("says \"1 comment\" for one", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM.slice(0, 1) });
    expect(words(part(markup, "comment-count")?.whole ?? "")).toBe("1 comment");
  });

  it("isn't there at all with no comments", () => {
    const markup = storyAt("user-sam");
    expect(part(markup, "comment-count")).toBeNull();
    expect(words(part(markup, "player")?.whole ?? "")).not.toMatch(/\bcomments?\b/i);
  });

  it("counts only the comments on the answer showing", () => {
    expect(part(storyAt("user-alex", { comments: ON_SAM }), "comment-count")).toBeNull();
  });

  // Its tap area (an ::after) is at least 44px tall (CLAUDE.md), and mustn't
  // cover the bottom of Open in Spotify above it, or the caption (where a tap
  // moves between answers) or the line below it: it fills the
  // space between them. (The space under it is only there with comments,
  // when the story scrolls anyway.)
  it("has a tap area at least 44px tall that stays between Open in Spotify and what's under it", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM });
    const classes = (open = "") => open.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    const spacing = (name: string) => {
      const value = name.match(/-(?:\[(\d+(?:\.\d+)?)px\]|(\d+(?:\.\d+)?))$/);
      return value?.[1] ? Number(value[1]) : Number(value?.[2] ?? NaN) * 4;
    };
    const count = classes(part(markup, "comment-count")?.open);
    const reach = (side: "top" | "bottom") =>
      Math.max(0, ...count.filter((name) => new RegExp(`^after:-(${side}|inset-y|inset)-(\\d|\\[)`).test(name)).map(spacing));
    expect(count).toContain("leading-[18px]");
    expect(reach("top") + 18 + reach("bottom")).toBeGreaterThanOrEqual(44);

    const spotify = markup.indexOf('data-action="spotify"');
    const column = markup.slice(markup.lastIndexOf("<div", spotify), spotify).match(/\bgap-([\d.]+)\b/)?.[1];
    expect(column, "the gap under Open in Spotify").toBeDefined();
    expect(reach("top")).toBeLessThanOrEqual(Number(column) * 4);

    // Under it: the song row's own padding, then the caption or the line,
    // whichever comes first (their margins are read from the code).
    const row = classes(part(markup, "song")?.open);
    const padding = Math.max(0, ...row.filter((name) => /^pb-/.test(name)).map(spacing));
    const code = read("src/features/mix/player-view.tsx");
    const margins = [
      code.match(/className="mt-([\d.]+)[^"]*">\{detail\.caption\}/)?.[1],
      code.match(/className="mt-([\d.]+)[^"]*bg-mix-rule/)?.[1],
    ];
    for (const margin of margins) expect(margin, "a margin under the song row").toBeDefined();
    expect(reach("bottom")).toBeLessThanOrEqual(padding + Math.min(...margins.map((margin) => Number(margin) * 4)));
  });

  it("adds no space under the song row without comments", () => {
    const row = part(storyAt("user-sam"), "song")?.open ?? "";
    expect(row, "the song row").not.toBe("");
    expect(row).not.toMatch(/\bpb-/);
  });
});

describe("the comments", () => {
  it("come after the story's line, in order: each name, then the words, then when", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM });
    const player = part(markup, "player");
    const list = part(markup, "comments");
    expect(list, "the comments").not.toBeNull();
    expect(list?.start).toBeGreaterThanOrEqual(player?.end ?? Infinity);
    const text = words(list?.whole ?? "");
    // (Each photo is a letter here, as the test people have none; "Reply"
    // follows each one's time.)
    expect(text).toMatch(
      /^Comments R Riley no shot you picked this again \S+ Reply C Casey the album art goes hard \S+ Reply A Alex 🤷‍♂️🤷‍♂️🤷‍♂️ \S+ Reply$/,
    );
    // "Comments" is a heading for screen readers only.
    expect(list?.whole).toMatch(/<h3[^>]*class="sr-only"[^>]*>Comments<\/h3>/);
  });

  it("with none: nothing at all after the line, not even a line saying there are none", () => {
    const markup = storyAt("user-sam");
    expect(part(markup, "comments")).toBeNull();
    expect(words(markup)).not.toMatch(/No comments yet|Start the conversation/);
    const player = part(markup, "player");
    const box = markup.indexOf("data-comment-box");
    expect(markup.slice(player?.end ?? 0, box)).toMatch(/^(<\/div>)+<form[^>]*$/);
  });
});

describe("the comment box", () => {
  it("is pinned under the story, outside the part that scrolls, with a thin line above it", () => {
    const markup = storyAt("user-sam", { comments: ON_SAM });
    const scroller = markup.indexOf("data-pull-scroll");
    const box = markup.match(/<form[^>]*data-comment-box[^>]*class="([^"]*)"/);
    expect(box, "the comment box").not.toBeNull();
    expect(box?.[1].split(/\s+/)).toEqual(expect.arrayContaining(["shrink-0", "border-t"]));
    expect(markup.indexOf("data-comment-box")).toBeGreaterThan(part(markup, "comments")?.end ?? Infinity);
    expect(scroller).toBeLessThan(markup.indexOf("data-comment-box"));
  });

  it("is 40px tall with one line: the box and its button", () => {
    const markup = storyAt("user-sam");
    const field = markup.match(/<textarea[^>]*id="mix-comment"[^>]*class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    expect(field).toContain("min-h-10");
    expect(field).toContain("py-[7px]");
    const button = markup.match(/<button(?=[^>]*aria-label="Post comment")[^>]*class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    expect(button).toContain("size-10");
  });
});

describe("the story's sizes (story-sizes.ts)", () => {
  it("keep the space round the cover bigger than its least, and the cover's least size in Lewis's 220–240px", () => {
    expect(STORY.gapMin).toBeLessThan(STORY.gap);
    expect(STORY.artMin).toBeLessThan(STORY.artMax);
    expect(STORY.artMin).toBeGreaterThanOrEqual(220);
    expect(STORY.artMin).toBeLessThanOrEqual(240);
  });

  // ART_FLOOR, worked out (as CSS would) for a screen `height` px tall with
  // safe areas of `top` and `bottom` px (the status bar or notch, the home bar).
  function floorAt(height: number, top: number, bottom: number) {
    const sum = ART_FLOOR.replace(/100dvh/g, `${height}px`)
      .replace(/env\(safe-area-inset-top\)/g, `${top}px`)
      .replace(/env\(safe-area-inset-bottom\)/g, `${bottom}px`)
      .replace(/0\.75rem/g, "12px")
      .replace(/calc\(/g, "(")
      .replace(/\bmax\(/g, "Math.max(")
      .replace(/px/g, "");
    expect(sum, "ART_FLOOR is a clamp()").toMatch(/^clamp\(/);
    const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));
    return Function("clamp", `return ${sum}`)(clamp) as number;
  }

  it("let the cover shrink further only when the story is short (Lewis's choice), going by the story's own height", () => {
    expect(STORY.artMinShort).toBeGreaterThanOrEqual(150);
    expect(STORY.artMinShort).toBeLessThan(STORY.artMin);
    // From the Home Screen: an iPhone 14 to 16, an 11 or XR, a Pro Max.
    for (const [height, top, bottom] of [[844, 47, 34], [896, 48, 34], [932, 59, 34]]) {
      expect(floorAt(height, top, bottom), `${height}px tall`).toBe(STORY.artMin);
    }
    // A 12 or 13 mini, an X or 11 Pro: their notch and home bar leave less
    // room, so a little less, but still in Lewis's 220–240px.
    for (const [height, top, bottom] of [[812, 50, 34], [812, 44, 34]]) {
      expect(floorAt(height, top, bottom), `${height}px tall, notch ${top}px`).toBeGreaterThanOrEqual(220);
      expect(floorAt(height, top, bottom), `${height}px tall, notch ${top}px`).toBeLessThan(STORY.artMin);
    }
    // An iPhone SE from the Home Screen and in Safari, a small Android phone's browser.
    for (const [height, top, bottom] of [[667, 20, 0], [553, 0, 0], [640, 0, 0]]) {
      expect(floorAt(height, top, bottom), `${height}px tall`).toBe(STORY.artMinShort);
    }
    // In between, in proportion (never a sudden jump).
    const story = (STORY.tallStory + STORY.shortStory) / 2;
    expect(floorAt(story + STORY.topBar + STORY.commentBox, 0, 0)).toBeCloseTo((STORY.artMin + STORY.artMinShort) / 2, 5);
  });

  it("give the cover's row that floor, from the screen's height (so the keyboard never resizes it)", () => {
    const stage = part(storyAt("user-sam"), "stage");
    expect(stage?.open).toContain(`min-height:${ART_FLOOR}`);
    expect(ART_FLOOR).toContain("100dvh");
  });
});

describe("the pop-out", () => {
  const popout = () => renderToStaticMarkup(createElement(MixPopout, null, createElement("p", null, "inside")));

  it("fills the whole screen in the mix's background, with no rounded edges, border or margins", () => {
    const screen = part(popout(), "mix-screen");
    expect(screen, "the screen").not.toBeNull();
    const classes = screen?.open.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    expect(classes).toEqual(expect.arrayContaining(["absolute", "inset-0", "bg-mix-bg"]));
    expect(classes.filter((name) => /^(rounded|border|shadow|inset-x-|top-|bottom-|max-w-|mx-)/.test(name))).toEqual([]);
  });

  it("keeps its top bar as the part you swipe down to close it, with \"Midweek Mix\" in the mix's accent", () => {
    const markup = popout();
    expect(markup).toMatch(/<div data-drag-handle[^>]*>/);
    expect(markup).toMatch(/<h2[^>]*class="[^"]*\btext-mix-accent\b[^"]*"[^>]*>Midweek Mix<\/h2>/);
  });

  // Pulling down from the top of its content closes it, like an Instagram
  // story (checked in a browser), so there's no pull to refresh's dial.
  it("has no pull to refresh, as pulling down from the top of its content closes it", () => {
    expect(popout()).not.toContain("data-pull-refresh");
    expect(read("src/features/mix/popout.tsx")).toMatch(/pullFrom: panelRef/);
  });

  // The spec: swiping down never closes answering once you've chosen a song
  // or typed (nor the rack while you edit your caption): only the top bar
  // still does. The pinned prompt card is a place to swipe from too, so it
  // has to give way. (Touches in the scrolling part itself are checked by
  // useSlidingDialog's pullFrom, in a browser.)
  describe("swiping down from its top part", () => {
    // Just enough of a page for closest() and querySelector() with the simple
    // selectors the pop-out uses: tag names and [attribute]s, comma-separated.
    type Fake = { tag: string; attrs: Set<string>; parent: Fake | null; children: Fake[] };
    const matches = (node: Fake, selectors: string) =>
      selectors.split(",").some((one) => {
        const s = one.trim();
        return s.startsWith("[") ? node.attrs.has(s.slice(1, -1)) : node.tag === s;
      });
    function element(tag: string, attrs: string[] = [], parent: Fake | null = null): Fake & Element {
      const node: Fake = { tag, attrs: new Set(attrs), parent, children: [] };
      parent?.children.push(node);
      return Object.assign(node, {
        closest(selectors: string) {
          for (let at: Fake | null = node; at; at = at.parent) if (matches(at, selectors)) return at;
          return null;
        },
        querySelector(selectors: string) {
          const below = [...node.children];
          for (let next = below.shift(); next; next = below.shift()) {
            if (matches(next, selectors)) return next;
            below.push(...next.children);
          }
          return null;
        },
      }) as unknown as Fake & Element;
    }
    function page() {
      const panel = element("div");
      const topBar = element("div", ["data-drag-handle"], panel);
      const backButton = element("button", [], topBar);
      const title = element("h2", [], topBar);
      const card = element("section", ["data-drag-handle"], panel);
      const prompt = element("p", [], card);
      const scroller = element("div", ["data-pull-scroll"], panel);
      const inScroll = element("p", [], scroller);
      return { panel, topBar, backButton, title, prompt, scroller, inScroll };
    }

    it("closes from the top bar or the pinned prompt card, but not a button, nor the scrolling part (which pullFrom handles)", () => {
      const { panel, topBar, backButton, title, prompt, inScroll } = page();
      expect(swipeClosesFrom(title, topBar, panel)).toBe(true);
      expect(swipeClosesFrom(prompt, topBar, panel)).toBe(true);
      expect(swipeClosesFrom(backButton, topBar, panel)).toBe(false);
      expect(swipeClosesFrom(inScroll, topBar, panel)).toBe(false);
    });

    it("never closes from the pinned prompt card while something below says to keep it open, though the top bar still does", () => {
      const { panel, topBar, title, prompt, scroller } = page();
      scroller.attrs.add("data-keep-open");
      expect(swipeClosesFrom(prompt, topBar, panel)).toBe(false);
      expect(swipeClosesFrom(title, topBar, panel)).toBe(true);
    });
  });
});

describe("the mix's colours", () => {
  const css = read("src/app/globals.css");

  it.each([
    ["mix-bg", "#0d0a10"],
    ["mix-card", "#1f1826"],
    ["mix-accent", "#f0a8bb"],
    ["mix-label", "#b9a8d9"],
    ["mix-rule", "rgb(196 166 230 / 0.35)"],
  ])("--color-%s is %s in globals.css", (name, value) => {
    expect(css).toMatch(new RegExp(`--color-${name}: ${value.replace(/[()/.]/g, "\\$&")};`));
  });

  it("are used only on the mix's own screens: not Home's CD, the Feed's story bar or any other page", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(tsx?|css)$/.test(entry.name)) files.push(path);
      }
    };
    walk(project("src"));
    const users = files
      .filter((file) => /\b(?:bg|text|border|ring|from|via|to|fill|stroke|outline)-mix-(?:bg|card|accent|label|rule)\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(project(""), file).replace(/\\/g, "/"))
      .sort();
    expect(users.length).toBeGreaterThan(0);
    const shared = ["cd.tsx", "home-cd.tsx", "live-cd.tsx", "bar-view.tsx", "feed-bar.tsx"].map((name) => `src/features/mix/${name}`);
    for (const file of users) {
      expect(file.startsWith("src/features/mix/"), file).toBe(true);
      expect(shared, file).not.toContain(file);
    }
  });
});
