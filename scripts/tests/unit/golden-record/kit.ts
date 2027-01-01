// A pretend phone for the golden record's tests, on top of ../posts/hooks-kit.ts
// (which stands in for React's hooks but runs no effects). Here effects run
// and tidy up after themselves, refs hold a pretend element, and waits of a
// twentieth of a second or more only pass when a test lets them
// (phone.wait(ms)):
//
//   vi.mock("react", async (original) => (await import("./kit")).withEffects(await original()));
//
//   const phone = newPhone();                       // stubs window, localStorage, timers…
//   const page = await openPage(phone, () => createElement(Thing, { ... }));
//   await page.tap([inPost(PICK), isRecord], "the record button");
//
// Looking for something that isn't there fails the test on an expect().
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, vi } from "vitest";
import { all, parse, wordsOf, type Node } from "../admin/outline";
import { event, forgetUnmounted, render, resetHooks, settle, withTestHooks, type Found } from "../posts/hooks-kit";

type ReactModule = typeof import("react");
type Props = Record<string, unknown> & { children?: ReactNode };
export type Test = (found: Found) => boolean;

// --- React, with effects ---------------------------------------------------------------------

type Held = { deps?: readonly unknown[]; tidy?: () => void };
let effects: (() => void)[] = [];

const same = (one?: readonly unknown[], other?: readonly unknown[]) =>
  !!one && !!other && one.length === other.length && one.every((value, index) => Object.is(value, other[index]));

export function withEffects(original: ReactModule): ReactModule {
  const kit = withTestHooks(original);
  const runEffect = (effect: () => unknown, deps?: readonly unknown[]) => {
    const held = kit.useRef<Held | null>(null);
    const before = held.current;
    if (before && same(before.deps, deps)) return;
    const now: Held = { deps };
    held.current = now;
    effects.push(() => {
      before?.tidy?.();
      const tidy = effect();
      if (typeof tidy === "function") now.tidy = tidy as () => void;
    });
  };
  const live = {
    useEffect: runEffect,
    useLayoutEffect: runEffect,
    useInsertionEffect: runEffect,
    // In the browser, so what the store holds now (not the server's answer).
    useSyncExternalStore: (subscribe: (onChange: () => void) => unknown, getSnapshot: () => unknown) => {
      runEffect(() => subscribe(() => {}), []);
      return getSnapshot();
    },
  };
  return { ...kit, ...live, default: { ...kit, ...live } } as unknown as ReactModule;
}

// --- The phone ----------------------------------------------------------------------------------

type Timer = { id: number; due: number; run: () => void; every?: number };
type Watcher = { seen: (entries: unknown[]) => void; watching: boolean };

const listeners = { addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true };
const box = { left: 0, right: 390, top: 0, bottom: 600, width: 390, height: 600, x: 0, y: 0 };

function pretendElement() {
  const element = {
    ...listeners,
    open: false,
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    scrollTop: 0,
    offsetHeight: 600,
    showModal: () => void (element.open = true),
    show: () => void (element.open = true),
    close: () => void (element.open = false),
    focus() {},
    blur() {},
    animate: () => ({ finished: Promise.resolve(), cancel() {}, ...listeners }),
    setAttribute() {},
    removeAttribute() {},
    toggleAttribute() {},
    hasAttribute: () => false,
    contains: () => true,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => box,
    scrollIntoView() {},
    scrollTo() {},
  };
  return element;
}

// A phone with nothing kept on it yet. `storage: "broken"` is a browser that
// refuses to keep anything.
export function newPhone() {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, String(value)),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
  };
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const SHORT = 50;
  let timers: Timer[] = [];
  let clock = 0;
  let ids = 1_000_000;
  let watchers: Watcher[] = [];

  const later = (run: () => void, ms = 0, every?: number) => {
    const timer = { id: ids++, due: clock + ms, run, every };
    timers.push(timer);
    return timer.id;
  };
  const setTimeout = (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) =>
    ms < SHORT ? realSetTimeout(run, ms, ...args) : later(() => run(...args), ms);
  const clearTimeout = (id: unknown) => {
    if (typeof id === "number") timers = timers.filter((timer) => timer.id !== id);
    else realClearTimeout(id as never);
  };
  class IntersectionObserver {
    watcher: Watcher;
    constructor(seen: Watcher["seen"]) {
      this.watcher = { seen, watching: false };
      watchers.push(this.watcher);
    }
    observe() {
      this.watcher.watching = true;
    }
    unobserve() {
      this.watcher.watching = false;
    }
    disconnect() {
      this.watcher.watching = false;
    }
  }
  const document = { ...listeners, visibilityState: "visible", hidden: false, activeElement: null, documentElement: pretendElement(), body: pretendElement(), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const globals = {
    setTimeout,
    clearTimeout,
    setInterval: (run: () => void, ms: number) => later(run, ms, ms),
    clearInterval: clearTimeout,
    requestAnimationFrame: (run: (time: number) => void) => realSetTimeout(() => run(clock), 0),
    cancelAnimationFrame: (id: unknown) => realClearTimeout(id as never),
    matchMedia: () => ({ ...listeners, matches: false }),
    localStorage: storage,
    sessionStorage: { ...storage, getItem: () => null, setItem() {} },
    navigator: { userAgent: "a phone", maxTouchPoints: 5, vibrate: () => true },
    document,
    IntersectionObserver,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    HTMLElement: class {},
    fetch: vi.fn(async () => new Response(null, { status: 204 })),
  };
  const window = { ...listeners, ...globals, location: { href: "https://radia.test/feed", search: "", pathname: "/feed" }, history: { state: null, replaceState() {}, pushState() {}, back() {} }, scrollY: 0, innerHeight: 800, innerWidth: 390, scrollTo() {}, visualViewport: null, getComputedStyle: () => ({}) };
  for (const [name, value] of Object.entries({ ...globals, window })) vi.stubGlobal(name, value);

  return {
    // Everything being watched for has come on screen.
    scrollThrough() {
      for (const { seen, watching } of [...watchers]) if (watching) seen([{ isIntersecting: true, intersectionRatio: 1, boundingClientRect: box }]);
      watchers = watchers.filter((one) => one.watching);
    },
    // The next wait that ends within `ms`, if any, is over.
    nextTimer(until: number): boolean {
      const [next] = timers.filter((timer) => timer.due <= until).sort((a, b) => a.due - b.due);
      if (!next) {
        vi.setSystemTime(Date.now() + until - clock);
        clock = until;
        return false;
      }
      vi.setSystemTime(Date.now() + Math.max(0, next.due - clock));
      clock = Math.max(clock, next.due);
      if (next.every) next.due = clock + next.every;
      else timers = timers.filter((timer) => timer !== next);
      next.run();
      return true;
    },
    now: () => clock,
  };
}
export type Phone = ReturnType<typeof newPhone>;

// --- The page -------------------------------------------------------------------------------------

// The path down to the first element passing the last test that's inside one
// passing the test before it, and so on.
function pathTo(node: unknown, tests: Test[]): Found[] | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const path = pathTo(child, tests);
      if (path) return path;
    }
    return null;
  }
  if (!isValidElement<Props>(node)) return null;
  const found = { type: String(node.type), props: node.props };
  const [first, ...others] = tests;
  const rest = first(found) ? others : tests;
  if (rest.length === 0) return [found];
  const below = pathTo(node.props.children, rest);
  return below && [found, ...below];
}

export async function openPage(phone: Phone, root: () => ReactNode) {
  resetHooks();
  forgetUnmounted();
  effects = [];
  const Page = () => root();
  const view = render(createElement(Page), renderToStaticMarkup);
  const elements = new WeakMap<object, unknown>();

  function attachRefs(node: unknown) {
    if (Array.isArray(node)) return node.forEach(attachRefs);
    if (!isValidElement<Props>(node)) return;
    const { ref } = node.props;
    if (typeof ref === "function") ref(pretendElement());
    else if (ref && typeof ref === "object") {
      if (!elements.has(ref)) elements.set(ref, pretendElement());
      (ref as { current: unknown }).current = elements.get(ref);
    }
    attachRefs(node.props.children);
  }

  // Draws, runs the effects and lets promises carry on, until it's settled.
  async function update() {
    for (let round = 0; round < 8; round += 1) {
      attachRefs(view.tree());
      const due = effects;
      effects = [];
      for (const effect of due) effect();
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  await update();

  const text = (found: Found) => wordsOf(parse(renderToStaticMarkup(found.props.children)));
  const page = {
    tree: (): Node => parse(view.markup()),
    words: () => wordsOf(parse(view.markup())),
    update,
    // Lets saves that are still running finish, then draws again.
    async settle() {
      await settle();
      await update();
    },
    async wait(ms: number) {
      const until = phone.now() + ms;
      while (phone.nextTimer(until)) await update();
      await update();
    },
    // A tap on an element, which travels up from it as in a browser.
    async tap(tests: Test[], what: string) {
      const path = pathTo(view.tree(), tests);
      expect(path, `${what} is on screen`).not.toBeNull();
      let stopped = false;
      const target = {
        closest: (selector: string) => {
          const tags = selector.split(",").map((one) => one.trim());
          return path!.some((found) => tags.includes(found.type)) ? {} : null;
        },
      };
      for (const found of path!.toReversed()) {
        const { onClick } = found.props;
        if (typeof onClick !== "function") continue;
        onClick(event({ target, currentTarget: pretendElement(), timeStamp: 1000, stopPropagation: () => (stopped = true) }));
        if (stopped) break;
      }
      await update();
    },
    tapButton: (label: string) =>
      page.tap([(found) => found.type === "button" && (found.props["aria-label"] === label || text(found) === label)], `the “${label}” button`),
    // Esc, or the phone's back gesture, in the window that's open.
    async goBack() {
      const [open] = view.all((found) => found.type === "dialog" && typeof found.props.onCancel === "function");
      expect(open, "a window that Esc and the back gesture close").toBeDefined();
      const itself = pretendElement();
      (open.props.onCancel as (e: unknown) => void)(event({ target: itself, currentTarget: itself, cancelable: true }));
      await update();
    },
  };
  return page;
}
export type Page = Awaited<ReturnType<typeof openPage>>;

// --- Posts ------------------------------------------------------------------------------------------

export const inPost = (pickId: string): Test => (found) => found.type === "article" && found.props["data-post"] === pickId;
export const isRecord: Test = (found) => found.type === "button" && found.props["data-action"] === "golden-record";
export const isCount: Test = (found) => "data-golden-count" in found.props;

// What a drawn post says about golden records: its record button (null: no
// button), its number (null: none shown) and whether it has the gold border.
export function goldenOf(tree: Node, pickId: string) {
  const posts = all(tree, (one) => one.tag === "article" && one.attributes["data-post"] === pickId);
  expect(posts, `one post with the ID ${pickId}`).toHaveLength(1);
  const buttons = all(posts[0], (one) => one.tag === "button" && one.attributes["data-action"] === "golden-record");
  const counts = all(posts[0], (one) => "data-golden-count" in one.attributes);
  return {
    button: buttons.length ? (buttons[0].attributes["aria-pressed"] === "true" ? "chosen" : "not chosen") : null,
    count: counts.length ? (/\d+/.exec(wordsOf(counts[0]))?.[0] ?? "") : null,
    border: "data-golden" in posts[0].attributes,
  };
}
