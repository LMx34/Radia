// Replying in a Midweek Mix story (PlayerView in src/features/mix/
// player-view.tsx), following taps:
// - "View N replies" shows the replies under the comment (inside
//   data-part="replies"), oldest first, each with a ↳ hidden from screen
//   readers and announced as "Reply to Riley", and becomes "Hide replies";
// - "Reply" puts the box into reply mode: "Replying to Riley" with a ×
//   (data-part="replying-to"), nothing added to the words; × leaves it and
//   keeps the words;
// - posting in reply mode sends the comment tapped as `replyTo`, leaves reply
//   mode and shows the reply at once in its opened thread; if it can't be
//   saved, it goes, and the words and reply mode come back with the note.
// There's no browser here: ../posts/hooks-kit.ts stands in for React's hooks.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RackComment } from "@/features/mix/load-rack";
import type { StoryAudio } from "@/features/mix/story-audio";
import { postMixComment } from "@/features/mix/view-actions";
import { PlayerView } from "@/features/mix/player-view";
import { event, render, resetHooks, settle, words, type Found } from "../posts/hooks-kit";
import { COVER, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("react", async (importOriginal) => {
  const { withTestHooks } = await import("../posts/hooks-kit");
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
vi.mock("@/components/bottom-sheet", async () => {
  const { createElement: make } = await import("react");
  return {
    BottomSheet: ({ title, children, footer }: { title: string; children?: ReactNode; footer?: ReactNode }) =>
      make("section", { "data-sheet": "" }, make("h2", null, title), children, footer),
    useCloseSheet: () => () => {},
  };
});
vi.mock("@/features/mix/view-actions", () => ({
  postMixComment: vi.fn(async () => ({})),
  markMixViewed: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/features/mix/actions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/mix/actions")>()),
  setMixLike: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/features/analytics/mix-events", () => ({ recordMixListen: vi.fn(), recordMixOpen: vi.fn(), recordMixSpotifyOpen: vi.fn() }));
vi.mock("@/features/analytics/spotify-opens", () => ({ recordSpotifyOpen: vi.fn() }));
vi.mock("@/features/analytics/playbacks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/analytics/playbacks")>()),
  recordPlayback: vi.fn(),
}));
vi.mock("@/features/analytics/timing-queue", () => ({ recordTiming: () => {} }));
const posted = vi.mocked(postMixComment);

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2), albumArt: COVER });

const comment = (id: string, name: string | null, body: string, hour: number, parentId: string | null = null): RackComment => ({
  id,
  answerId: SAM.id,
  authorId: name === null ? "user-ghost" : `user-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: at(hour),
  parentId,
  gif: null,
});
const RILEYS = comment("c-riley", "Riley", "no shot you picked this again", 5);
const CASEYS = comment("c-casey", "Casey", "the album art goes hard", 6);
const ALEXS_REPLY = comment("r-alex", "Alex", "he always does this", 7, "c-riley");
const JORDANS_REPLY = comment("r-jordan", "Jordan", "iconic behaviour", 8, "c-riley");
const ALL = [RILEYS, CASEYS, ALEXS_REPLY, JORDANS_REPLY];

const audio: StoryAudio = {
  status: "stopped",
  muted: false,
  start: () => {},
  toggle: () => {},
  stop: () => {},
  setMuted: () => {},
  watchProgress: () => () => {},
};

function story(comments: RackComment[] = ALL) {
  return render(
    createElement(PlayerView, {
      queue: [SAM],
      index: 0,
      details: { [SAM.id]: { caption: null, previewSources: [], spotifyUrl: "https://open.spotify.com/track/x" } },
      comments,
      likes: [],
      you: YOU,
      prompt: PROMPT,
      now: WEDNESDAY_NOON,
      audio,
      onIndex: () => {},
      onRack: () => {},
      onShown: () => {},
    }),
    renderToStaticMarkup,
  );
}

type View = ReturnType<typeof story>;

const isHidden = (props: Record<string, unknown>) =>
  props.hidden === true ||
  props.hidden === "" ||
  /(^|\s)hidden(\s|$)/.test(String(props.className ?? "")) ||
  (props.style as { display?: string } | undefined)?.display === "none";

function shownOnly(node: unknown): ReactNode {
  if (Array.isArray(node)) return node.map(shownOnly);
  if (!node || typeof node !== "object" || !("props" in node)) return node as ReactNode;
  const element = node as { type: string; props: Record<string, unknown> & { children?: ReactNode }; key: string | null };
  if (typeof element.type === "string" && isHidden(element.props)) return null;
  return createElement(element.type, { ...element.props, key: element.key ?? undefined }, shownOnly(element.props.children));
}
const shownMarkup = (view: View) => renderToStaticMarkup(shownOnly(view.tree()));
const shownWords = (view: View) => words(shownMarkup(view));

function shownAll(view: View, test: (found: Found) => boolean, tree: unknown = view.tree()): Found[] {
  const results: Found[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
    if (typeof element.type === "string" && isHidden(element.props)) return;
    const found = { type: String(element.type), props: element.props };
    if (test(found)) results.push(found);
    walk(element.props.children);
  };
  walk(tree);
  return results;
}
const part = (name: string) => (found: Found) => found.props["data-part"] === name;
const buttons = (view: View, name: string) => shownAll(view, (found) => found.type === "button" && part(name)(found));
const text = (found: Found) => words(renderToStaticMarkup(found.props.children ?? null));
const tap = (found: Found) => (found.props.onClick as (e: unknown) => void)(event());

function marked(node: unknown, test: (props: Record<string, unknown>) => boolean): ReactNode {
  if (Array.isArray(node)) return node.map((child) => marked(child, test));
  if (!node || typeof node !== "object" || !("props" in node)) return node as ReactNode;
  const element = node as { type: string; props: Record<string, unknown> & { children?: ReactNode }; key: string | null };
  const extra = test(element.props) ? { "data-marker": "" } : {};
  return createElement(element.type, { ...element.props, ...extra, key: element.key ?? undefined }, marked(element.props.children, test));
}

// The button (by data-part) that comes first after `body` in the markup.
function buttonAfter(view: View, body: string, name: string) {
  const tree = view.tree();
  const markup = renderToStaticMarkup(tree as ReactNode);
  const at = markup.indexOf(body);
  expect(at, `"${body}" is showing`).toBeGreaterThan(-1);
  const list = shownAll(view, (found) => found.type === "button" && part(name)(found), tree);
  const places = list.map((found) => renderToStaticMarkup(marked(tree, (props) => props === found.props)).indexOf("data-marker"));
  const index = places.findIndex((place) => place > at);
  expect(index, `a ${name} button after "${body}"`).toBeGreaterThan(-1);
  return list[index]!;
}

const textarea = (view: View) => {
  const [found] = shownAll(view, (element) => element.type === "textarea");
  expect(found, "the comment box").toBeDefined();
  return found!;
};
const type = (view: View, value: string) =>
  (textarea(view).props.onChange as (e: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
const submit = (view: View) => {
  const [form] = shownAll(view, (element) => element.type === "form");
  expect(form, "the comment box's form").toBeDefined();
  (form!.props.onSubmit as (e: unknown) => void)(event());
};
const bar = (view: View) => shownAll(view, part("replying-to"))[0];
const barText = (view: View) => {
  const found = bar(view);
  return found ? text(found) : null;
};
function cancelButton(view: View) {
  const found = bar(view);
  expect(found, "the Replying to bar").toBeDefined();
  const inside = shownAll(view, (element) => element.type === "button", found!.props.children);
  expect(inside, "a × in the bar").toHaveLength(1);
  return inside[0]!;
}
function shownReplies(view: View): string[] {
  const markup = shownMarkup(view);
  return [...markup.matchAll(/data-part="replies"/g)].map((match) => {
    const start = markup.lastIndexOf("<", match.index);
    const tag = markup.slice(start + 1).match(/^[a-z0-9]+/)?.[0] ?? "div";
    let depth = 0;
    const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    pattern.lastIndex = start;
    for (let found = pattern.exec(markup); found; found = pattern.exec(markup)) {
      depth += found[1] ? -1 : 1;
      if (depth === 0) return markup.slice(start, found.index + found[0].length);
    }
    return markup.slice(start);
  });
}

const TALL_ENOUGH =
  /(^|\s)(min-h|h|size)-(1[1-9]|[2-9]\d)(\.\d+)?(\s|$)|(^|\s)(min-h|h|size)-\[(4[4-9]|[5-9]\d)px\]|(^|\s)after:-(inset|inset-y|top|bottom)-/;

beforeEach(() => {
  resetHooks();
  posted.mockReset();
  posted.mockResolvedValue({});
});

describe("showing replies in a story", () => {
  it("“View 2 replies” shows them under the comment, oldest first, then becomes “Hide replies”, which hides them", () => {
    const view = story();
    expect(shownWords(view)).not.toContain(ALEXS_REPLY.body);
    tap(buttonAfter(view, RILEYS.body, "view-replies"));
    const said = words(shownReplies(view)[0] ?? "");
    expect(said.indexOf(ALEXS_REPLY.body)).toBeGreaterThan(-1);
    expect(said.indexOf(JORDANS_REPLY.body)).toBeGreaterThan(said.indexOf(ALEXS_REPLY.body));
    const markup = shownMarkup(view);
    expect(markup.indexOf(ALEXS_REPLY.body)).toBeGreaterThan(markup.indexOf(RILEYS.body));
    expect(markup.indexOf(JORDANS_REPLY.body)).toBeLessThan(markup.indexOf(CASEYS.body));
    expect(text(buttonAfter(view, RILEYS.body, "view-replies"))).toMatch(/Hide replies/);
    tap(buttonAfter(view, RILEYS.body, "view-replies"));
    expect(shownWords(view)).not.toContain(ALEXS_REPLY.body);
  });

  it("shown replies each have a Reply, a ↳ hidden from screen readers, and are announced as replies to the comment's author", () => {
    const view = story();
    tap(buttonAfter(view, RILEYS.body, "view-replies"));
    expect(buttons(view, "reply").map(text)).toEqual(["Reply", "Reply", "Reply", "Reply"]);
    const [replies] = shownReplies(view);
    expect((replies ?? "").match(/↳/g)).toHaveLength(2);
    const heard = (replies ?? "").replace(/<([a-z0-9]+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, "");
    expect(heard).not.toContain("↳");
    expect(heard.match(/Reply to Riley/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe("replying in a story", () => {
  it("tapping Reply puts the box into reply mode: “Replying to Riley” with a ×, and nothing added to the words", () => {
    const view = story();
    expect(bar(view)).toBeUndefined();
    tap(buttonAfter(view, RILEYS.body, "reply"));
    expect(barText(view)).toMatch(/Replying to Riley/);
    cancelButton(view);
    expect(textarea(view).props.value).toBe("");
  });

  it("× leaves reply mode without posting, and keeps the words typed", () => {
    const view = story();
    tap(buttonAfter(view, RILEYS.body, "reply"));
    type(view, "Half a thought");
    tap(cancelButton(view));
    expect(bar(view)).toBeUndefined();
    expect(textarea(view).props.value).toBe("Half a thought");
    expect(posted).not.toHaveBeenCalled();
  });

  it("posting in reply mode sends the comment tapped, leaves reply mode, and shows the reply at once in its opened thread", async () => {
    let finish: (value: { error?: string }) => void = () => {};
    posted.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const view = story();
    tap(buttonAfter(view, CASEYS.body, "reply"));
    type(view, "it really does");
    submit(view);
    expect(posted.mock.calls).toEqual([[SAM.id, "it really does", CASEYS.id]]);
    expect(bar(view)).toBeUndefined();
    expect(textarea(view).props.value).toBe("");
    expect(shownReplies(view).map(words).join(" ")).toContain("it really does");
    finish({});
    await settle();
  });

  it("tapping Reply on a reply names whose reply it is, and sends that reply as the one replied to", () => {
    const view = story();
    tap(buttonAfter(view, RILEYS.body, "view-replies"));
    tap(buttonAfter(view, JORDANS_REPLY.body, "reply"));
    expect(barText(view)).toMatch(/Replying to Jordan/);
    type(view, "so iconic");
    submit(view);
    expect(posted.mock.calls).toEqual([[SAM.id, "so iconic", JORDANS_REPLY.id]]);
  });

  it("when a reply can't be saved, it disappears, and the words come back in reply mode with the note", async () => {
    posted.mockResolvedValue({ error: "That comment has been deleted." });
    const view = story();
    tap(buttonAfter(view, RILEYS.body, "reply"));
    type(view, "Gone already?");
    submit(view);
    await settle();
    const outsideTheBox = shownMarkup(view).replace(/<textarea\b[^>]*>[\s\S]*?<\/textarea>/g, "");
    expect(outsideTheBox).not.toContain("Gone already?");
    expect(textarea(view).props.value).toBe("Gone already?");
    expect(barText(view)).toMatch(/Replying to Riley/);
    expect(shownWords(view)).toContain("That comment has been deleted.");
  });

  it("says “Replying to Someone” for a comment by someone whose name you can't see", () => {
    const view = story([comment("c-ghost", null, "words from the past", 5)]);
    tap(buttonAfter(view, "words from the past", "reply"));
    expect(barText(view)).toMatch(/Replying to Someone/);
  });

  it("“Reply”, “View N replies” and the × are each at least 44px to tap", () => {
    const view = story();
    const reply = buttons(view, "reply")[0];
    const more = buttons(view, "view-replies")[0];
    tap(buttonAfter(view, RILEYS.body, "reply"));
    const cancel = cancelButton(view);
    for (const [what, found] of [
      ["Reply", reply],
      ["View N replies", more],
      ["×", cancel],
    ] as const) {
      expect(found, what).toBeDefined();
      expect(String(found?.props.className ?? ""), what).toMatch(TALL_ENOUGH);
    }
  });
});
