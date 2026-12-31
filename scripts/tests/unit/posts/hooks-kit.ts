// A tiny stand-in for React in the browser, for tests that tap things. There's
// no DOM here, so a test file swaps React's hooks for the ones below
// (vi.mock("react", ...) with withTestHooks), and render() calls the
// components itself, keeping each one's state between renders. What it
// gives back is plain markup (the tree with every component resolved), and
// a way to find an element and call its handlers (onClick, onChange,
// onSubmit), after which the tree is drawn again.
//
// It follows React where the tests need it to:
// - useState, useReducer, useRef, useId, useMemo, useCallback, useContext and
//   use(context) keep their values for each component between renders (a
//   component is known by where it sits in the tree, and its key);
// - useOptimistic shows its updates until the transition they were made in
//   ends (startTransition with an async function ends when it settles);
// - effects never run (nothing here is on a screen);
// - after forgetUnmounted(), a component that stops being drawn loses its
//   state, so it starts afresh if it comes back. Otherwise it's kept.
import type { ReactElement, ReactNode } from "react";

type Props = Record<string, unknown> & { children?: ReactNode };
type ReactModule = typeof import("react");

const CONTEXT = Symbol.for("react.context");
const CONSUMER = Symbol.for("react.consumer");
const MEMO = Symbol.for("react.memo");
const FORWARD_REF = Symbol.for("react.forward_ref");
const PROVIDER = Symbol.for("react.provider");

type Slot = { value: unknown };
type Optimistic = { transition: number | null; action: unknown }[];

const state = {
  slots: new Map<string, Slot[]>(),
  component: null as string | null,
  index: 0,
  contexts: new Map<unknown, unknown[]>(),
  transition: null as number | null,
  transitions: 0,
  running: new Set<Promise<unknown>>(),
  ended: new Set<number>(),
  drawn: null as Set<string> | null, // the components in this draw, once forgetUnmounted() is on
  react: null as ReactModule | null,
};

function slot(initial: () => unknown): Slot {
  if (!state.component) throw new Error("A hook was called outside a component.");
  const list = state.slots.get(state.component) ?? [];
  state.slots.set(state.component, list);
  const index = state.index++;
  list[index] ??= { value: initial() };
  return list[index];
}

function readContext(context: unknown): unknown {
  const stack = state.contexts.get(context);
  if (stack && stack.length > 0) return stack[stack.length - 1];
  return (context as { _currentValue?: unknown })._currentValue;
}

function startTransition(callback: () => unknown) {
  const id = ++state.transitions;
  const before = state.transition;
  state.transition = id;
  let result: unknown;
  try {
    result = callback();
  } finally {
    state.transition = before;
  }
  if (result && typeof (result as Promise<unknown>).then === "function") {
    const running = Promise.resolve(result as Promise<unknown>)
      .catch(() => {})
      .finally(() => {
        state.ended.add(id);
        state.running.delete(running);
      });
    state.running.add(running);
  } else {
    state.ended.add(id);
  }
}

const hooks = {
  useState<T>(initial: T | (() => T)) {
    const held = slot(() => (typeof initial === "function" ? (initial as () => T)() : initial));
    const set = (next: T | ((current: T) => T)) => {
      held.value = typeof next === "function" ? (next as (current: T) => T)(held.value as T) : next;
    };
    return [held.value as T, set] as const;
  },
  useReducer<S, A>(reducer: (current: S, action: A) => S, initialArg: S, init?: (arg: S) => S) {
    const held = slot(() => (init ? init(initialArg) : initialArg));
    const dispatch = (action: A) => {
      held.value = reducer(held.value as S, action);
    };
    return [held.value as S, dispatch] as const;
  },
  useRef<T>(initial: T) {
    return slot(() => ({ current: initial })).value as { current: T };
  },
  useId() {
    const component = state.component ?? "";
    const index = state.index;
    return slot(() => `id-${component.replace(/[^a-zA-Z0-9]/g, "")}-${index}`).value as string;
  },
  useMemo<T>(make: () => T) {
    slot(() => undefined);
    return make();
  },
  useCallback<T>(callback: T) {
    slot(() => undefined);
    return callback;
  },
  useContext(context: unknown) {
    return readContext(context);
  },
  use(usable: unknown) {
    if (usable && (usable as { $$typeof?: symbol }).$$typeof === CONTEXT) return readContext(usable);
    throw new Error("use() with a promise isn't supported in these tests.");
  },
  useOptimistic<S, A>(base: S, reducer?: (current: S, action: A) => S) {
    const held = slot(() => [] as Optimistic);
    const updates = (held.value as Optimistic).filter(
      (update) => update.transition === null || !state.ended.has(update.transition),
    );
    held.value = updates;
    const shown = updates.reduce<S>((current, update) => (reducer ? reducer(current, update.action as A) : (update.action as S)), base);
    const add = (action: A) => {
      (held.value as Optimistic).push({ transition: state.transition, action });
    };
    return [shown, add] as const;
  },
  useTransition() {
    slot(() => undefined);
    return [false, startTransition] as const;
  },
  startTransition,
  useDeferredValue<T>(value: T) {
    return value;
  },
  useSyncExternalStore<T>(_subscribe: unknown, getSnapshot: () => T, getServerSnapshot?: () => T) {
    return (getServerSnapshot ?? getSnapshot)();
  },
  useActionState<S, P>(action: (current: S, payload: P) => S | Promise<S>, initial: S) {
    const held = slot(() => initial);
    const dispatch = (payload: P) => {
      startTransition(async () => {
        held.value = await action(held.value as S, payload);
      });
    };
    return [held.value as S, dispatch, false] as const;
  },
  useEffect() {},
  useLayoutEffect() {},
  useInsertionEffect() {},
  useImperativeHandle() {},
  useEffectEvent<T>(callback: T) {
    return callback;
  },
  useDebugValue() {},
};

// What a test file's vi.mock("react", ...) gives back.
export function withTestHooks(original: ReactModule): ReactModule {
  state.react = original;
  return { ...original, ...hooks, default: { ...original, ...hooks } } as unknown as ReactModule;
}

// Forgets every component's state (call before each test).
export function resetHooks() {
  state.slots.clear();
  state.contexts.clear();
  state.ended.clear();
  state.running.clear();
  state.transition = null;
  state.component = null;
  state.drawn = null;
}

// From now until the next resetHooks(), a component missing from a draw loses
// its state, as React does when it unmounts one.
export function forgetUnmounted() {
  state.drawn = new Set();
}

function nameOf(type: unknown): string {
  return (type as { displayName?: string; name?: string }).displayName ?? (type as { name?: string }).name ?? "Anonymous";
}

function resolve(node: unknown, path: string): ReactNode {
  const React = state.react;
  if (!React) throw new Error("withTestHooks() hasn't been used for react in this test file.");
  if (node === null || node === undefined || typeof node === "boolean") return null;
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return node as ReactNode;
  if (Array.isArray(node)) {
    return node.map((child, index) => {
      const key = React.isValidElement(child) && child.key !== null ? `k${child.key}` : `i${index}`;
      return React.createElement(React.Fragment, { key }, resolve(child, `${path}[${key}]`));
    });
  }
  if (typeof node === "object" && node !== null && Symbol.iterator in node && !React.isValidElement(node)) {
    return resolve([...(node as Iterable<unknown>)], path);
  }
  if (!React.isValidElement<Props>(node)) return null;
  const element = node as ReactElement<Props> & { ref?: unknown };
  const type = element.type as unknown;
  const props = element.props;

  if (typeof type === "string") {
    const children = resolve(props.children, `${path}/${type}`);
    return React.createElement(type, { ...props, key: element.key ?? undefined }, children);
  }
  if (typeof type === "function") {
    const component = `${path}/${nameOf(type)}`;
    const outer = { component: state.component, index: state.index };
    state.component = component;
    state.index = 0;
    state.drawn?.add(component);
    let rendered: unknown;
    try {
      rendered = (type as (props: Props) => unknown)(props);
    } finally {
      state.component = outer.component;
      state.index = outer.index;
    }
    return resolve(rendered, component);
  }
  if (typeof type === "symbol") return resolve(props.children, path);
  if (type && typeof type === "object") {
    const kind = (type as { $$typeof?: symbol }).$$typeof;
    if (kind === CONTEXT || kind === PROVIDER) {
      const context = kind === PROVIDER ? (type as { _context: unknown })._context : type;
      const stack = state.contexts.get(context) ?? [];
      state.contexts.set(context, stack);
      stack.push(props.value);
      try {
        return resolve(props.children, `${path}/context`);
      } finally {
        stack.pop();
      }
    }
    if (kind === CONSUMER) {
      const context = (type as { _context: unknown })._context;
      return resolve((props.children as unknown as (value: unknown) => ReactNode)(readContext(context)), path);
    }
    if (kind === MEMO) {
      return resolve(React.createElement((type as { type: never }).type, { ...props, key: element.key ?? undefined }), path);
    }
    if (kind === FORWARD_REF) {
      const render = (type as { render: (props: Props, ref: unknown) => unknown }).render;
      return resolve(React.createElement(function ForwardRef(inner: Props) { return render(inner, null) as ReactNode; }, props), path);
    }
  }
  return null;
}

export type Found = { type: string; props: Props };

// Draws `root`, keeping state between draws. `markup()` draws it afresh.
export function render(root: ReactElement, renderToStaticMarkup: (node: ReactNode) => string) {
  const draw = () => {
    state.drawn?.clear();
    const tree = resolve(root, "root");
    if (state.drawn) {
      for (const component of state.slots.keys()) if (!state.drawn.has(component)) state.slots.delete(component);
    }
    return tree;
  };

  function all(test: (found: Found) => boolean): Found[] {
    const results: Found[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!state.react?.isValidElement<Props>(node)) return;
      const found = { type: String(node.type), props: node.props };
      if (test(found)) results.push(found);
      walk(node.props.children);
    };
    walk(draw());
    return results;
  }

  return {
    tree: draw,
    markup: () => renderToStaticMarkup(draw()),
    all,
    // The first element passing `test`; fails the test if there isn't one.
    find(test: (found: Found) => boolean, what = "the element"): Found {
      const [found] = all(test);
      if (!found) throw new Error(`Couldn't find ${what}.`);
      return found;
    },
  };
}

// Waits for every transition started so far to settle.
export async function settle() {
  for (let round = 0; round < 10; round += 1) {
    await Promise.all([...state.running]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (state.running.size === 0) return;
  }
}

// A pretend event for handlers.
export function event(fields: Record<string, unknown> = {}) {
  return {
    preventDefault() {},
    stopPropagation() {},
    currentTarget: {},
    target: {},
    nativeEvent: {},
    ...fields,
  };
}

// The words in some markup, as a person reads them (tags gone, entities decoded).
export function words(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// The text inside an element of the resolved tree.
export function textOf(node: unknown, renderToStaticMarkup: (node: ReactNode) => string): string {
  return words(renderToStaticMarkup(node as ReactNode));
}
