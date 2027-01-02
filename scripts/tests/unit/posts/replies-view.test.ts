// Replies on a post's comments (src/features/posts/comments.tsx), in the
// Feed's comments sheet, in the post's inline preview on the Feed, and on a
// post's own page:
// - a small "Reply" (<button data-part="reply">) under every comment and
//   reply;
// - tapping it puts the box into reply mode: a bar (data-part="replying-to")
//   saying "Replying to Sam" with a × to cancel, and nothing added to the
//   words; × leaves reply mode and keeps the words;
// - posting in reply mode sends the comment tapped as `replyTo`, leaves reply
//   mode, and shows the reply straight away in its thread, opened; if it
//   can't be saved, it goes, and the words and reply mode come back with a
//   note;
// - a comment with replies has "View N replies" (<button
//   data-part="view-replies">), with the replies hidden until it's tapped,
//   when they show (inside data-part="replies"), oldest first, each with a
//   ↳ hidden from screen readers and announced as "Reply to Sam", and it
//   becomes "Hide replies";
// - comments with no replies have neither;
// - the Feed's preview shows only original comments, and "View all N
//   comments" counts the replies too;
// - "Delete this comment?" adds "Its reply will be deleted too." / "Its N
//   replies will be deleted too." for a comment with replies.
// There's no browser here: hooks-kit.ts stands in for React's hooks, so taps
// can be followed. That the box is focused in reply mode, and how it looks on
// a phone, are checked in a browser.
import { createElement, Fragment, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { postComment, removeComment } from "@/features/posts/actions";
import { CommentButton, CommentsPreview, CommentsSection, PostComments, type PostComment } from "@/features/posts/comments";
import { event, render, resetHooks, settle, words, type Found } from "./hooks-kit";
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
const posted = vi.mocked(postComment);
const removed = vi.mocked(removeComment);

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const NOW = Date.parse("2026-12-20T06:00:00Z");
const minutes = (n: number) => Date.parse("2026-12-20T03:00:00Z") + n * 60_000;
const YOU = { id: testUser.id, name: "Test Person", photo: null };

const person = (name: string) => `user-${name.toLowerCase()}`;
const comment = (id: string, name: string | null, body: string, minute: number, parentId: string | null = null): PostComment => ({
  id,
  authorId: name === null ? "user-ghost" : name === "Test Person" ? testUser.id : person(name),
  name,
  photo: null,
  body,
  postedAt: minutes(minute),
  parentId,
  gif: null,
});

// Oldest first, as the Feed and the post page load them: two comments, Sam's
// with two replies and Riley's with one (yours, the newest of all).
const SAMS = comment("c-sam", "Sam", "Such a good song", 1);
const RILEYS = comment("c-riley", "Riley", "Never heard this before", 2);
const ALEXS_REPLY = comment("r-alex", "Alex", "Agreed, on repeat", 3, "c-sam");
const CASEYS_REPLY = comment("r-casey", "Casey", "Same here", 4, "c-sam");
const YOUR_REPLY = comment("r-you", "Test Person", "Try the whole album", 5, "c-riley");
const ALL = [SAMS, RILEYS, ALEXS_REPLY, CASEYS_REPLY, YOUR_REPLY];

type Options = { comments?: PostComment[]; isYourPick?: boolean };

// The Feed's version: the comment button and the preview, with the sheet.
function feedPost({ comments = ALL, isYourPick = false }: Options = {}) {
  const root = createElement(PostComments, {
    pickId: PICK,
    author: "Jordan",
    comments,
    you: YOU,
    isYourPick,
    canComment: true,
    now: NOW,
  } as ComponentProps<typeof PostComments>, createElement(Fragment, null, createElement(CommentButton), createElement(CommentsPreview)));
  return render(root, renderToStaticMarkup);
}

// A post's own page: the comments listed under the post.
function postPage({ comments = ALL, isYourPick = false }: Options = {}) {
  const root = createElement(PostComments, {
    pickId: PICK,
    author: "Jordan",
    comments,
    you: YOU,
    isYourPick,
    canComment: true,
    now: NOW,
    inline: true,
  } as ComponentProps<typeof PostComments>, createElement(CommentsSection));
  return render(root, renderToStaticMarkup);
}

type View = ReturnType<typeof render>;

const isHidden = (props: Record<string, unknown>) =>
  props.hidden === true ||
  props.hidden === "" ||
  /(^|\s)hidden(\s|$)/.test(String(props.className ?? "")) ||
  (props.style as { display?: string } | undefined)?.display === "none";

// The tree with everything hidden from sight taken out.
function shownOnly(node: unknown): ReactNode {
  if (Array.isArray(node)) return node.map(shownOnly);
  if (!node || typeof node !== "object" || !("props" in node)) return node as ReactNode;
  const element = node as { type: string; props: Record<string, unknown> & { children?: ReactNode }; key: string | null };
  if (typeof element.type === "string" && isHidden(element.props)) return null;
  return createElement(element.type, { ...element.props, key: element.key ?? undefined }, shownOnly(element.props.children));
}
const shownWords = (view: View) => words(renderToStaticMarkup(shownOnly(view.tree())));
const shownMarkup = (view: View) => renderToStaticMarkup(shownOnly(view.tree()));

const part = (name: string) => (found: Found) => found.props["data-part"] === name;

// Every element passing `test` that isn't hidden from sight, in order.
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
const buttons = (view: View, name: string) => shownAll(view, (found) => found.type === "button" && part(name)(found));
const deletes = (view: View) =>
  shownAll(view, (found) => found.type === "button" && /^Delete\b/.test(String(found.props["aria-label"] ?? "")));
const text = (found: Found) => words(renderToStaticMarkup(found.props.children ?? null));

function openSheet(view: View) {
  const button = view.find((found) => found.type === "button" && found.props["data-action"] === "comments", "the comment button");
  (button.props.onClick as (e: unknown) => void)(event());
}

// The button `name` (by data-part, or a predicate) that comes first after
// `body` in the markup, i.e. the one belonging to that comment.
function buttonAfter(view: View, body: string, matches: (found: Found) => boolean) {
  const tree = view.tree();
  const markup = renderToStaticMarkup(tree as ReactNode);
  const at = markup.indexOf(body);
  expect(at, `"${body}" is showing`).toBeGreaterThan(-1);
  const list = shownAll(view, (found) => found.type === "button" && matches(found), tree);
  // Each button's place in the markup, found by drawing a marker into it.
  const places = list.map((found) => {
    const marked = renderToStaticMarkup(shownOrAll(tree, (props) => props === found.props));
    return marked.indexOf("data-marker");
  });
  const index = places.findIndex((place) => place > at);
  expect(index, `a button after "${body}"`).toBeGreaterThan(-1);
  return list[index]!;
}

// The tree with a marker on the element whose props pass `test`.
function shownOrAll(node: unknown, test: (props: Record<string, unknown>) => boolean): ReactNode {
  if (Array.isArray(node)) return node.map((child) => shownOrAll(child, test));
  if (!node || typeof node !== "object" || !("props" in node)) return node as ReactNode;
  const element = node as { type: string; props: Record<string, unknown> & { children?: ReactNode }; key: string | null };
  const extra = test(element.props) ? { "data-marker": "" } : {};
  return createElement(
    element.type,
    { ...element.props, ...extra, key: element.key ?? undefined },
    shownOrAll(element.props.children, test),
  );
}

const tap = (found: Found) => (found.props.onClick as (e: unknown) => void)(event());
const replyTo = (view: View, body: string) => tap(buttonAfter(view, body, part("reply")));
const viewRepliesOf = (view: View, body: string) => buttonAfter(view, body, part("view-replies"));
const deleteButtonOf = (view: View, body: string) =>
  buttonAfter(view, body, (found) => /^Delete\b/.test(String(found.props["aria-label"] ?? "")));

function textarea(view: View) {
  return view.find((found) => found.type === "textarea", "the comment box");
}
function type(view: View, value: string) {
  (textarea(view).props.onChange as (e: unknown) => void)(event({ target: { value }, currentTarget: { value } }));
}
function submit(view: View) {
  const form = view.find((found) => found.type === "form", "the comment box's form");
  (form.props.onSubmit as (e: unknown) => void)(event());
}
const bar = (view: View) => view.all(part("replying-to"))[0];
const barText = (view: View) => {
  const found = bar(view);
  return found ? text(found) : null;
};
function cancelButton(view: View) {
  const found = bar(view);
  expect(found, "the Replying to bar").toBeDefined();
  const inside: Found[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as { type: unknown; props: Record<string, unknown> & { children?: ReactNode } };
    if (element.type === "button") inside.push({ type: "button", props: element.props });
    walk(element.props.children);
  };
  walk(found!.props.children);
  expect(inside, "a × in the bar").toHaveLength(1);
  return inside[0]!;
}

// The words inside the shown replies area (data-part="replies") after `body`'s comment.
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

// A tap area of at least 44px: a height of 11 (44px) or more, or a negative
// ::after inset that makes it so.
const TALL_ENOUGH =
  /(^|\s)(min-h|h|size)-(1[1-9]|[2-9]\d)(\.\d+)?(\s|$)|(^|\s)(min-h|h|size)-\[(4[4-9]|[5-9]\d)px\]|(^|\s)after:-(inset|inset-y|top|bottom)-/;

beforeEach(() => {
  resetHooks();
  posted.mockReset();
  posted.mockResolvedValue({});
  removed.mockReset();
  removed.mockResolvedValue({ ok: true });
});

describe("the Feed's preview under a post", () => {
  it("shows only the latest original comments, never replies, and counts the replies in “View all”", () => {
    const view = feedPost();
    const preview = words(view.markup());
    expect(preview).toContain("Sam Such a good song");
    expect(preview).toContain("Riley Never heard this before");
    for (const reply of [ALEXS_REPLY, CASEYS_REPLY, YOUR_REPLY]) expect(preview).not.toContain(reply.body);
    expect(preview).toContain("View all 5 comments");
  });

  it("shows the first two original comments when none are liked, never replies", () => {
    const jamies = comment("c-jamie", "Jamie", "Third comment here", 3);
    const later = comment("r-later", "Alex", "A late reply to Sam", 9, "c-sam");
    const preview = words(feedPost({ comments: [SAMS, RILEYS, jamies, ALEXS_REPLY, later] }).markup());
    expect(preview).toContain(`Sam ${SAMS.body}`);
    expect(preview).toContain("Riley Never heard this before");
    expect(preview).not.toContain("Jamie Third comment here");
    expect(preview).not.toContain(later.body);
    expect(preview).toContain("View all 5 comments");
  });

  it("offers “View all” when there's one comment and a reply to it, counting both", () => {
    const preview = words(feedPost({ comments: [SAMS, ALEXS_REPLY] }).markup());
    expect(preview).toContain("Such a good song");
    expect(preview).not.toContain(ALEXS_REPLY.body);
    expect(preview).toContain("View all 2 comments");
  });
});

describe("the comments sheet on the Feed", () => {
  it("has a Reply under every comment, and each comment's replies hidden behind “View N replies”", () => {
    const view = feedPost();
    openSheet(view);
    expect(buttons(view, "reply").map(text)).toEqual(["Reply", "Reply"]);
    const shown = shownWords(view);
    for (const reply of [ALEXS_REPLY, CASEYS_REPLY, YOUR_REPLY]) expect(shown).not.toContain(reply.body);
    expect(text(viewRepliesOf(view, SAMS.body))).toMatch(/View 2 replies/);
    expect(text(viewRepliesOf(view, RILEYS.body))).toMatch(/View 1 reply\b/);
    expect(buttons(view, "view-replies")).toHaveLength(2);
  });

  it("“View 2 replies” shows them under the comment, oldest first, then becomes “Hide replies”, which hides them", () => {
    const view = feedPost();
    openSheet(view);
    tap(viewRepliesOf(view, SAMS.body));
    const [replies] = shownReplies(view);
    expect(replies, "Sam's replies").toBeDefined();
    const said = words(replies ?? "");
    expect(said).toContain("Alex");
    expect(said.indexOf(ALEXS_REPLY.body)).toBeGreaterThan(-1);
    expect(said.indexOf(CASEYS_REPLY.body)).toBeGreaterThan(said.indexOf(ALEXS_REPLY.body));
    expect(said).not.toContain(YOUR_REPLY.body); // Riley's stays closed
    const markup = shownMarkup(view);
    expect(markup.indexOf(ALEXS_REPLY.body)).toBeGreaterThan(markup.indexOf(SAMS.body));
    expect(markup.indexOf(ALEXS_REPLY.body)).toBeLessThan(markup.indexOf(RILEYS.body));
    expect(text(viewRepliesOf(view, SAMS.body))).toMatch(/Hide replies/);

    tap(viewRepliesOf(view, SAMS.body));
    expect(shownWords(view)).not.toContain(ALEXS_REPLY.body);
    expect(text(viewRepliesOf(view, SAMS.body))).toMatch(/View 2 replies/);
  });

  it("shown replies each have a Reply, a ↳ hidden from screen readers, and are announced as replies to the comment's author", () => {
    const view = feedPost();
    openSheet(view);
    tap(viewRepliesOf(view, SAMS.body));
    expect(buttons(view, "reply").map(text)).toEqual(["Reply", "Reply", "Reply", "Reply"]);
    const [replies] = shownReplies(view);
    expect((replies ?? "").match(/↳/g)).toHaveLength(2);
    // Read without what's hidden from screen readers, there's no arrow, and
    // each reply says whose comment it answers.
    const heard = (replies ?? "").replace(/<([a-z0-9]+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, "");
    expect(heard).not.toContain("↳");
    expect(heard.match(/Reply to Sam/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("tapping Reply puts the box into reply mode: “Replying to Sam” with a ×, and nothing added to the words", () => {
    const view = feedPost();
    openSheet(view);
    expect(bar(view)).toBeUndefined();
    replyTo(view, SAMS.body);
    expect(barText(view)).toMatch(/Replying to Sam/);
    cancelButton(view);
    expect(textarea(view).props.value).toBe("");
  });

  it("× leaves reply mode without posting, and keeps the words typed", () => {
    const view = feedPost();
    openSheet(view);
    replyTo(view, SAMS.body);
    type(view, "Half a thought");
    tap(cancelButton(view));
    expect(bar(view)).toBeUndefined();
    expect(textarea(view).props.value).toBe("Half a thought");
    expect(posted).not.toHaveBeenCalled();
  });

  it("posting in reply mode sends the comment tapped, leaves reply mode, and shows the reply at once in its opened thread", async () => {
    let finish: (value: { error?: string }) => void = () => {};
    posted.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const view = feedPost();
    openSheet(view);
    replyTo(view, RILEYS.body);
    type(view, "Start with track 3");
    submit(view);
    expect(posted).toHaveBeenCalledTimes(1);
    expect(posted.mock.calls[0]).toEqual([PICK, "Start with track 3", RILEYS.id]);
    expect(bar(view)).toBeUndefined();
    expect(textarea(view).props.value).toBe("");
    const thread = shownReplies(view).map(words).join(" ");
    expect(thread).toContain("Start with track 3");
    expect(thread).toContain(YOUR_REPLY.body);
    finish({});
    await settle();
  });

  it("tapping Reply on a reply names whose reply it is, and sends that reply as the one replied to", () => {
    const view = feedPost();
    openSheet(view);
    tap(viewRepliesOf(view, SAMS.body));
    replyTo(view, ALEXS_REPLY.body);
    expect(barText(view)).toMatch(/Replying to Alex/);
    type(view, "Me too");
    submit(view);
    expect(posted.mock.calls[0]).toEqual([PICK, "Me too", ALEXS_REPLY.id]);
  });

  it("when a reply can't be saved, it disappears, and the words come back in reply mode with the note", async () => {
    posted.mockResolvedValue({ error: "That comment has been deleted." });
    const view = feedPost();
    openSheet(view);
    replyTo(view, SAMS.body);
    type(view, "Gone already?");
    submit(view);
    await settle();
    const outsideTheBox = shownMarkup(view).replace(/<textarea\b[^>]*>[\s\S]*?<\/textarea>/g, "");
    expect(outsideTheBox).not.toContain("Gone already?");
    expect(textarea(view).props.value).toBe("Gone already?");
    expect(barText(view)).toMatch(/Replying to Sam/);
    expect(shownWords(view)).toContain("That comment has been deleted.");
  });

  it("says “Replying to Someone” for a comment by someone whose name you can't see", () => {
    const view = feedPost({ comments: [comment("c-ghost", null, "words from the past", 1)], isYourPick: true });
    openSheet(view);
    replyTo(view, "words from the past");
    expect(barText(view)).toMatch(/Replying to Someone/);
  });

  it("“Reply”, “View N replies” and the × are each at least 44px to tap", () => {
    const view = feedPost();
    openSheet(view);
    const reply = buttons(view, "reply")[0];
    const more = buttons(view, "view-replies")[0];
    replyTo(view, SAMS.body);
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

describe("deleting a comment with replies", () => {
  const askFor = (view: View, body: string) => {
    tap(deleteButtonOf(view, body));
    return shownWords(view);
  };

  it("“Delete this comment?” says its replies will be deleted too, counting them", () => {
    const view = postPage({ isYourPick: true });
    expect(askFor(view, SAMS.body)).toMatch(/Delete this comment\?.*Its 2 replies will be deleted too\./);
  });

  it("says “Its reply will be deleted too.” for a comment with one reply", () => {
    const view = postPage({ isYourPick: true });
    expect(askFor(view, RILEYS.body)).toMatch(/Delete this comment\?.*Its reply will be deleted too\./);
  });

  it("says nothing about replies for a comment without any, or for a reply", () => {
    const lonely = comment("c-lonely", "Jamie", "Nobody answered me", 6);
    const view = postPage({ comments: [...ALL, lonely], isYourPick: true });
    const asked = askFor(view, lonely.body);
    expect(asked).toContain("Delete this comment?");
    expect(asked).not.toMatch(/deleted too/);
    expect(buttons(view, "reply").length).toBeGreaterThan(0);

    const again = postPage({ isYourPick: true });
    tap(viewRepliesOf(again, SAMS.body));
    const forReply = askFor(again, ALEXS_REPLY.body);
    expect(forReply).not.toMatch(/deleted too/);
  });

  it("lets you delete your own reply, and any reply on your own post, but not other people's on someone else's", () => {
    const theirs = postPage({ isYourPick: false });
    tap(viewRepliesOf(theirs, SAMS.body));
    tap(viewRepliesOf(theirs, RILEYS.body));
    const theirDeletes = deletes(theirs);
    expect(theirDeletes).toHaveLength(1);
    expect(deleteButtonOf(theirs, YOUR_REPLY.body)).toBeDefined(); // ...and it's your reply's
    expect(buttons(theirs, "reply")).toHaveLength(5);

    resetHooks();
    const yours = postPage({ isYourPick: true });
    tap(viewRepliesOf(yours, SAMS.body));
    tap(viewRepliesOf(yours, RILEYS.body));
    expect(deletes(yours)).toHaveLength(5);
  });
});

describe("a post's own page", () => {
  it("has a Reply under every comment, and the replies hidden behind “View N replies”", () => {
    const view = postPage();
    expect(buttons(view, "reply").map(text)).toEqual(["Reply", "Reply"]);
    expect(text(viewRepliesOf(view, SAMS.body))).toMatch(/View 2 replies/);
    expect(text(viewRepliesOf(view, RILEYS.body))).toMatch(/View 1 reply\b/);
    const shown = shownWords(view);
    for (const reply of [ALEXS_REPLY, CASEYS_REPLY, YOUR_REPLY]) expect(shown).not.toContain(reply.body);
  });

  it("comments with no replies have a Reply, and no “View replies” or replies area", () => {
    const view = postPage({ comments: [SAMS, RILEYS] });
    expect(buttons(view, "reply").map(text)).toEqual(["Reply", "Reply"]);
    expect(buttons(view, "view-replies")).toEqual([]);
    expect(view.all(part("replies"))).toEqual([]);
  });

  it("counts only the replies it has (the ones you can see)", () => {
    const view = postPage({ comments: [SAMS, CASEYS_REPLY] });
    expect(text(viewRepliesOf(view, SAMS.body))).toMatch(/View 1 reply\b/);
  });
});
