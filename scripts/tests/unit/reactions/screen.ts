// Drawing likes and comments and following taps on them, with
// ../posts/hooks-kit.ts standing in for React's hooks. A tap here travels up
// from what was tapped, as in a browser, until something stops it.
import { createElement, isValidElement, useState, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { vi } from "vitest";
import { PlayerView } from "@/features/mix/player-view";
import type { RackComment, RackLike } from "@/features/mix/load-rack";
import type { RackAnswer } from "@/features/mix/rack";
import { PostCard, type Post } from "@/features/posts/card";
import { CommentsSection, PostComments } from "@/features/posts/comments";
import { event, forgetUnmounted, render, resetHooks, words, type Found } from "../posts/hooks-kit";
import { NOW, PICK, post, PROMPT, SILENT, YOU } from "./people";

type Props = Record<string, unknown> & { children?: ReactNode };
export type Test = (found: Found) => boolean;
export const RECENT = "radia:recent-gifs";

// A phone with nothing focused, its clock at NOW, and nothing online. Call
// before each test.
export function freshScreen() {
  resetHooks();
  forgetUnmounted();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const memory = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
  });
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("document", { body: {}, activeElement: null, getElementById: () => null });
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("No network in unit tests")));
}

// The path from the top of the tree down to the first element passing `test`.
function pathTo(node: unknown, test: Test): Found[] | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const path = pathTo(child, test);
      if (path) return path;
    }
    return null;
  }
  if (!isValidElement<Props>(node)) return null;
  const found = { type: String(node.type), props: node.props };
  if (test(found)) return [found];
  const below = pathTo(node.props.children, test);
  return below && [found, ...below];
}

function screen(root: ReactNode) {
  const view = render(createElement("main", null, root), renderToStaticMarkup);
  const text = (found: Found) => words(renderToStaticMarkup(found.props.children));

  // Sends an event to the first element passing `test`, then to each one
  // around it. Gives back the elements that had something listening.
  function send(name: string, test: Test, fields: Record<string, unknown> = {}): Found[] {
    const path = pathTo(view.tree(), test);
    if (!path) throw new Error(`Nothing on screen to send ${name} to.`);
    const heard: Found[] = [];
    let stopped = false;
    const target = {
      closest: (selector: string) => {
        const tags = selector.split(",").map((one) => one.trim());
        return path.some((found) => tags.includes(found.type)) ? {} : null;
      },
    };
    for (const found of path.toReversed()) {
      const listener = found.props[name];
      if (typeof listener !== "function") continue;
      heard.push(found);
      const box = { left: 0, width: 390, top: 0, height: 800 };
      const currentTarget = { getBoundingClientRect: () => box };
      listener(event({ target, currentTarget, clientX: 300, timeStamp: 1000, stopPropagation: () => (stopped = true), ...fields }));
      if (stopped) break;
    }
    return heard;
  }

  const has = (test: Test) => view.all(test).length > 0;
  const tap = (test: Test, fields?: Record<string, unknown>) => send("onClick", test, fields);
  const button = (label: string): Test => (found) =>
    found.type === "button" && (found.props["aria-label"] === label || (!found.props["aria-label"] && text(found) === label));

  // The comment (or reply) with these words: everything in it, and what's in it.
  const row = (body: string): Test => (found) => "data-comment" in found.props && text(found).includes(body);
  const inside = (outer: Test, inner: Test) => {
    const found: Found[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!isValidElement<Props>(node)) return;
      const one = { type: String(node.type), props: node.props };
      if (inner(one)) found.push(one);
      walk(node.props.children);
    };
    walk(view.find(outer).props.children);
    return found;
  };
  const tapIn = (outer: Test, inner: Test) => {
    const [found] = inside(outer, inner);
    if (!found) throw new Error("Nothing like that in there to tap.");
    (found.props.onClick as (e: unknown) => void)(event());
  };

  const textarea = () => view.find((found) => found.type === "textarea", "the comment box").props;
  const boxForm: Test = (found) => found.type === "form" && "data-comment-box" in found.props;
  const partIn = (outer: Test, name: string) => inside(outer, (found) => found.props["data-part"] === name)[0];

  return {
    ...view,
    text,
    has,
    send,
    tap,
    button,
    row,
    inside,
    tapIn,
    words: () => words(view.markup()),
    // Each comment and reply on screen, in order, as words.
    comments: () => view.all((found) => "data-comment" in found.props).map(text),
    // What's in the comment box: its words, GIF, who it's replying to and any note.
    box: () => {
      const replying = partIn(boxForm, "replying-to");
      const gif = partIn(boxForm, "gif-attached");
      const [alert] = inside(boxForm, (found) => found.props.role === "alert");
      return {
        words: textarea().value,
        gif: gif ? /media\/(\w+)\//.exec(renderToStaticMarkup(gif.props.children))?.[1] : null,
        replying: replying ? inside(boxForm, (found) => found.props["data-part"] === "replying-to").map(text)[0]!.replace(/ ×$/, "") : null,
        note: alert ? text(alert) : null,
      };
    },
    type: (value: string) => (textarea().onChange as (e: unknown) => void)(event({ target: { value }, currentTarget: { value } })),
    submit: () => (view.find(boxForm, "the comment box").props.onSubmit as (e: unknown) => void)(event()),
    replyTo: (body: string) => tapIn(row(body), button("Reply")),
    // Chooses a GIF from the picker's Recent tab, then closes the picker.
    chooseGif: (id: string) => {
      tapIn(boxForm, (found) => found.props["data-part"] === "gif-pill");
      tap(button("Recent"));
      tap((found) => found.props["data-part"] === "gif-choice" && renderToStaticMarkup(found.props.children).includes(id));
    },
    // The names in the "Likes" sheet, in order.
    likers: () => inside((found) => found.props["data-sheet"] === "Likes", (found) => found.type === "li").map(text),
  };
}

export type Screen = ReturnType<typeof screen>;

// A post on the Feed.
export const feedPost = (changes: Partial<Post> = {}) => screen(createElement(PostCard, { post: post(changes) }));

// A post's own page: the comments listed under it.
export function postPage({ comments = [], likes, ...changes }: Omit<Partial<Post>, "comments"> & { comments?: NonNullable<Post["comments"]>["list"] }) {
  const shown = post({ ...changes, comments: undefined, ...(likes ? { likes } : {}) });
  const card = createElement(PostCard, { post: shown });
  const section = createElement(CommentsSection);
  return screen(
    createElement(PostComments, {
      pickId: PICK,
      author: shown.authorName,
      comments,
      you: YOU,
      isYourPick: shown.isYou,
      now: NOW,
      inline: true,
    } as ComponentProps<typeof PostComments>, card, section),
  );
}

type Stories = { queue: RackAnswer[]; at?: number; comments?: RackComment[]; likes?: RackLike[]; onIndex?: (index: number) => void; onRack?: () => void };

// The stories, which move between answers as the pop-out does.
function StoriesOf({ queue, at = 0, comments = [], likes = [], onIndex, onRack }: Stories) {
  const [index, setIndex] = useState(at);
  return createElement(PlayerView, {
    queue,
    index,
    details: Object.fromEntries(
      queue.map((one) => [one.id, { caption: "Windows down", previewSources: [], spotifyUrl: `https://open.spotify.com/track/${one.trackId}` }]),
    ),
    comments,
    likes,
    you: YOU,
    prompt: PROMPT,
    now: NOW,
    audio: SILENT,
    onIndex: (next: number) => {
      onIndex?.(next);
      setIndex(next);
    },
    onRack: () => onRack?.(),
    onShown: () => {},
  });
}
export const stories = (given: Stories) => screen(createElement(StoriesOf, given));

// A promise a test settles when it likes: a save that's still on its way.
export function waiting<T>() {
  let finish: (value: T) => void = () => {};
  let fail: (reason: Error) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { promise, finish, fail };
}
