// GIF comments on posts (src/features/posts/comments.tsx), in the Feed's
// comments sheet, the post's inline preview on the Feed, and a post's own
// page:
// - every comment box has a "GIF" pill (<button data-part="gif-pill">),
//   at least 44px to tap; tapping it opens the picker with its two tabs,
//   Trending and Recent, and "Powered by GIPHY", and the words typed stay;
//   Recent, before you've sent a GIF, says "GIFs you send will show up here.";
// - a posted GIF shows after the comment's words, as an
//   <img data-part="comment-gif"> inside a <picture>: the playing GIF, with a
//   still frame for "reduce motion" (<source media="(prefers-reduced-motion:
//   reduce)" srcset=…200w_s.gif>), its GIPHY title as its alt text (or
//   "GIF"), its width and height from gifSize, and no referrer; replies the
//   same;
// - the Feed's preview shows a GIF comment as its words then a small "GIF"
//   label (data-part="gif-label"), or just "GIF", never the picture;
// - comments without a GIF show no picture and no label.
// hooks-kit.ts stands in for React's hooks, so taps can be followed. How it
// looks, plays and loads on a phone is checked in a browser.
import { createElement, Fragment, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommentButton, CommentsPreview, CommentsSection, PostComments, type PostComment } from "@/features/posts/comments";
import type { CommentGif } from "@/lib/gifs";
import { event, render, resetHooks, words, type Found } from "./hooks-kit";
import { testUser } from "../support/user";

vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("./hooks-kit");
  return withTestHooks(await importOriginal());
});
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("next/link", async () => {
  const { createElement: make } = await import("react");
  return {
    default: ({ href, children, ...rest }: { href: string; children?: ReactNode; onClick?: unknown; prefetch?: unknown }) => {
      delete rest.onClick;
      delete rest.prefetch;
      return make("a", { href, ...rest }, children);
    },
  };
});
vi.mock("next/image", async () => {
  const { createElement: make } = await import("react");
  return { default: ({ src, alt }: { src: string; alt: string }) => make("img", { src, alt }) };
});
// The sheet, drawn plainly: its title, what's in it and its footer.
vi.mock("@/components/bottom-sheet", async () => {
  const { createElement: make } = await import("react");
  return {
    BottomSheet: ({ title, children, footer }: { title: string; children?: ReactNode; footer?: ReactNode }) =>
      make("section", { "data-sheet": "" }, make("h2", null, title), children, footer),
    useCloseSheet: () => () => {},
  };
});
vi.mock("@/features/posts/actions", () => ({
  postComment: vi.fn(async () => ({})),
  removeComment: vi.fn(async () => ({ ok: true })),
  setLike: vi.fn(async () => ({ ok: true })),
}));
// Nothing reaches GIPHY.
vi.mock("@/features/gifs/actions", () => ({
  findGifs: vi.fn(async () => ({ gifs: [] })),
}));

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const NOW = Date.parse("2026-12-20T06:00:00Z");
const minutes = (n: number) => Date.parse("2026-12-20T03:00:00Z") + n * 60_000;
const YOU = { id: testUser.id, name: "Test Person", photo: null };

const DANCE: CommentGif = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };
const UNTITLED: CommentGif = { id: "xT9IgG50Fb7Mi0prBC", title: null, width: 200, height: 400 };
const SMALL: CommentGif = { id: "l0MYt5jPR6QX5pnqM", title: "Small Wave GIF", width: 120, height: 90 };

const comment = (
  id: string,
  name: string,
  body: string,
  minute: number,
  gif: CommentGif | null = null,
  parentId: string | null = null,
): PostComment => ({
  id,
  authorId: `user-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: minutes(minute),
  parentId,
  gif,
});

const WITH_WORDS = comment("c-sam", "Sam", "This song slaps", 1, DANCE);
const GIF_ONLY = comment("c-riley", "Riley", "", 2, UNTITLED);
const PLAIN = comment("c-alex", "Alex", "Never heard this before", 3);

type Options = { comments: PostComment[] };

function feedPost({ comments }: Options) {
  const root = createElement(PostComments, {
    pickId: PICK,
    author: "Jordan",
    comments,
    you: YOU,
    isYourPick: false,
    canComment: true,
    now: NOW,
  } as ComponentProps<typeof PostComments>, createElement(Fragment, null, createElement(CommentButton), createElement(CommentsPreview)));
  return render(root, renderToStaticMarkup);
}

function postPage({ comments }: Options) {
  const root = createElement(PostComments, {
    pickId: PICK,
    author: "Jordan",
    comments,
    you: YOU,
    isYourPick: false,
    canComment: true,
    now: NOW,
    inline: true,
  } as ComponentProps<typeof PostComments>, createElement(CommentsSection));
  return render(root, renderToStaticMarkup);
}

type View = ReturnType<typeof render>;

const part = (name: string) => (found: Found) => found.props["data-part"] === name;
const tap = (found: Found) => (found.props.onClick as (e: unknown) => void)(event());
const text = (found: Found) => words(renderToStaticMarkup(found.props.children ?? null));

// Every element inside `found` passing `test`.
function inside(found: Found, test: (inner: Found) => boolean): Found[] {
  const results: Found[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
    const inner = { type: String(element.type), props: element.props };
    if (test(inner)) results.push(inner);
    walk(element.props.children);
  };
  walk(found.props.children);
  return results;
}

function openSheet(view: View) {
  tap(view.find((found) => found.type === "button" && found.props["data-action"] === "comments", "the comment button"));
}
const commentBox = (view: View) => view.find((found) => found.type === "form", "the comment box's form");
const gifPill = (view: View) => {
  const pills = inside(commentBox(view), (found) => found.type === "button" && part("gif-pill")(found));
  expect(pills, "a GIF pill in the comment box").toHaveLength(1);
  return pills[0]!;
};
const textarea = (view: View) => view.find((found) => found.type === "textarea", "the comment box");
function type(view: View, value: string) {
  (textarea(view).props.onChange as (e: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
}

// Each tag's attributes, by lower-case name (React may write srcSet as srcset).
function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of tag.matchAll(/([a-zA-Z-:]+)="([^"]*)"/g)) {
    found[match[1]!.toLowerCase()] = match[2]!.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  }
  return found;
}

// Each posted GIF: its <img> attributes, and the <source> tags of the
// <picture> around it (null if it isn't in one).
function postedGifs(markup: string) {
  return [...markup.matchAll(/<img\b[^>]*data-part="comment-gif"[^>]*>/g)].map((match) => {
    const at = match.index ?? 0;
    const open = markup.lastIndexOf("<picture", at);
    const close = markup.lastIndexOf("</picture>", at);
    const inPicture = open > -1 && open > close;
    const sources = inPicture
      ? [...markup.slice(open, at).matchAll(/<source\b[^>]*>/g)].map((source) => attributes(source[0]))
      : null;
    return { at, img: attributes(match[0]), sources };
  });
}

// A tap area of at least 44px: a height of 11 (44px) or more, or a negative
// ::after inset that makes it so.
const TALL_ENOUGH =
  /(^|\s)(min-h|h|size)-(1[1-9]|[2-9]\d)(\.\d+)?(\s|$)|(^|\s)(min-h|h|size)-\[(4[4-9]|[5-9]\d)px\]|(^|\s)after:-(inset|inset-y|top|bottom)-/;

const URLS = (id: string) => ({
  animated: `https://media.giphy.com/media/${id}/200w.gif`,
  still: `https://media.giphy.com/media/${id}/200w_s.gif`,
});

const memory = new Map<string, string>();

beforeEach(() => {
  resetHooks();
  memory.clear();
  // This device's storage, empty (Recent has nothing yet).
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
    clear: () => memory.clear(),
    key: (index: number) => [...memory.keys()][index] ?? null,
    get length() {
      return memory.size;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the GIF pill", () => {
  it("is in the comment box in the Feed's comments sheet", () => {
    const view = feedPost({ comments: [PLAIN] });
    openSheet(view);
    expect(text(gifPill(view))).toBe("GIF");
  });

  it("is in the comment box on a post's own page", () => {
    const view = postPage({ comments: [PLAIN] });
    expect(text(gifPill(view))).toBe("GIF");
  });

  it("is at least 44px to tap", () => {
    const view = postPage({ comments: [PLAIN] });
    expect(String(gifPill(view).props.className ?? "")).toMatch(TALL_ENOUGH);
  });

  it("opens the picker: Trending and Recent tabs, and “Powered by GIPHY”, keeping the words typed", () => {
    const view = postPage({ comments: [PLAIN] });
    type(view, "hello there");
    tap(gifPill(view));
    const shown = words(view.markup());
    expect(shown).toContain("Powered by GIPHY");
    const tabs = view.all((found) => found.type === "button" && ["Trending", "Recent"].includes(text(found)));
    expect(tabs.map(text).sort()).toEqual(["Recent", "Trending"]);
    for (const tab of tabs) expect(String(tab.props.className ?? ""), text(tab)).toMatch(TALL_ENOUGH);
    expect(textarea(view).props.value).toBe("hello there");
  });

  it("Recent says “GIFs you send will show up here.” before you've sent one", () => {
    const view = postPage({ comments: [PLAIN] });
    tap(gifPill(view));
    expect(words(view.markup())).not.toContain("GIFs you send will show up here.");
    tap(view.find((found) => found.type === "button" && text(found) === "Recent", "the Recent tab"));
    expect(words(view.markup())).toContain("GIFs you send will show up here.");
  });
});

describe("a posted GIF", () => {
  it("is the playing GIF inside a <picture>, with a still frame for “reduce motion”", () => {
    const [gif] = postedGifs(postPage({ comments: [WITH_WORDS] }).markup());
    expect(gif, "the posted GIF").toBeDefined();
    expect(gif!.img.src).toBe(URLS(DANCE.id).animated);
    expect(gif!.sources).toEqual(
      expect.arrayContaining([expect.objectContaining({ media: "(prefers-reduced-motion: reduce)", srcset: URLS(DANCE.id).still })]),
    );
  });

  it("has its GIPHY title as its description, or “GIF” with no title", () => {
    const gifs = postedGifs(postPage({ comments: [WITH_WORDS, GIF_ONLY] }).markup());
    expect(gifs.map((gif) => gif.img.alt)).toEqual(["Dance Party GIF", "GIF"]);
  });

  it("is at most 200px wide, in its own shape, with its width and height set", () => {
    const small = comment("c-small", "Casey", "tiny", 4, SMALL);
    const gifs = postedGifs(postPage({ comments: [WITH_WORDS, GIF_ONLY, small] }).markup());
    expect(gifs.map((gif) => [gif.img.width, gif.img.height])).toEqual([
      ["200", "113"],
      ["200", "400"],
      ["120", "90"],
    ]);
  });

  it("loads without telling GIPHY which page it's on", () => {
    const gifs = postedGifs(postPage({ comments: [WITH_WORDS, GIF_ONLY] }).markup());
    expect(gifs).toHaveLength(2);
    for (const gif of gifs) expect(gif.img.referrerpolicy).toBe("no-referrer");
  });

  it("comes after the comment's words", () => {
    const markup = postPage({ comments: [WITH_WORDS] }).markup();
    const [gif] = postedGifs(markup);
    expect(gif, "the posted GIF").toBeDefined();
    expect(markup.indexOf(WITH_WORDS.body)).toBeGreaterThan(-1);
    expect(markup.indexOf(WITH_WORDS.body)).toBeLessThan(gif!.at);
  });

  it("shows in the Feed's comments sheet the same way", () => {
    const view = feedPost({ comments: [WITH_WORDS] });
    openSheet(view);
    const [gif] = postedGifs(view.markup());
    expect(gif?.img).toEqual(expect.objectContaining({ alt: "Dance Party GIF", width: "200", height: "113", referrerpolicy: "no-referrer" }));
  });

  it("shows on a reply the same way, inside its thread once the replies are shown", () => {
    const reply = comment("r-casey", "Casey", "Same energy", 5, SMALL, PLAIN.id);
    const view = postPage({ comments: [PLAIN, reply] });
    tap(view.find((found) => found.type === "button" && part("view-replies")(found), "View 1 reply"));
    const markup = view.markup();
    const replies = markup.indexOf('data-part="replies"');
    const gifs = postedGifs(markup);
    expect(gifs).toHaveLength(1);
    expect(replies).toBeGreaterThan(-1);
    expect(gifs[0]!.at).toBeGreaterThan(replies);
    expect(gifs[0]!.at).toBeGreaterThan(markup.indexOf("Same energy"));
    expect(gifs[0]!.img).toEqual(expect.objectContaining({ alt: "Small Wave GIF", width: "120", height: "90", referrerpolicy: "no-referrer" }));
  });

  it("a comment without a GIF shows no picture, beside one with a GIF", () => {
    // Oldest first: the plain comment is written before Sam's.
    const plain = { ...PLAIN, postedAt: minutes(0) };
    const markup = postPage({ comments: [plain, WITH_WORDS] }).markup();
    const gifs = postedGifs(markup);
    expect(gifs).toHaveLength(1);
    expect(markup.match(/<picture\b/g) ?? []).toHaveLength(1);
    expect(words(markup)).toContain(PLAIN.body);
    // The plain comment's part of the page has no picture.
    const plainAt = markup.indexOf(PLAIN.body);
    const samAt = markup.indexOf(WITH_WORDS.body);
    expect(plainAt).toBeLessThan(samAt);
    expect(markup.slice(plainAt, samAt)).not.toMatch(/<picture|<img\b[^>]*giphy|data-part="comment-gif"/);
  });
});

describe("the Feed's preview under a post", () => {
  // The preview, without the sheet (which isn't open).
  const preview = (comments: PostComment[]) => feedPost({ comments }).markup();
  const labels = (markup: string) => [...markup.matchAll(/<(\w+)\b[^>]*data-part="gif-label"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => words(m[2] ?? ""));

  it("shows a GIF comment as its words then a small “GIF” label, never the picture", () => {
    const markup = preview([WITH_WORDS]);
    expect(labels(markup)).toEqual(["GIF"]);
    expect(words(markup)).toContain("Sam This song slaps GIF");
    expect(markup).not.toContain("giphy.com");
    expect(markup).not.toContain('data-part="comment-gif"');
    expect(markup).not.toMatch(/<picture\b/);
  });

  it("shows just “GIF” for a GIF with no words", () => {
    const markup = preview([GIF_ONLY]);
    expect(labels(markup)).toEqual(["GIF"]);
    expect(words(markup)).toContain("Riley GIF");
    expect(markup).not.toContain("giphy.com");
  });

  it("gives the label only to the GIF comment, after its words", () => {
    const markup = preview([WITH_WORDS, PLAIN]);
    expect(labels(markup)).toEqual(["GIF"]);
    const label = markup.indexOf('data-part="gif-label"');
    expect(label).toBeGreaterThan(markup.indexOf(WITH_WORDS.body));
    // The newer comment, without one, comes first.
    expect(markup.indexOf(PLAIN.body)).toBeLessThan(markup.indexOf(WITH_WORDS.body));
    expect(words(markup)).toContain("Alex Never heard this before");
  });
});
