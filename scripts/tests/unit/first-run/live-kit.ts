// A pretend phone or computer for the first-run setup's tests, on top of
// ../posts/hooks-kit.ts (which stands in for React's hooks but never runs
// effects). Here effects do run, so a component can check this device and
// load the account's preferences as it does in the app:
//
//   vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
//   vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
//   vi.mock("react/jsx-dev-runtime", …the same…);
//
//   const phone = device({ permission: "default" });   // stubs navigator, window, Notification…
//   const app = await mount(createElement(FirstRunSetup));
//   await app.tap("Maybe later");
//
// The server actions are the real ones, talking to the fake Supabase, so
// tests check what was saved rather than which helper saved it.
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { vi } from "vitest";
import { event, render, settle, withTestHooks, words, type Found } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";

type ReactModule = typeof import("react");
type Effect = () => unknown;

let waiting: Effect[] = [];

const same = (one: readonly unknown[] | undefined, other: readonly unknown[] | undefined) =>
  !!one && !!other && one.length === other.length && one.every((value, index) => Object.is(value, other[index]));

export function withLiveHooks(original: ReactModule): ReactModule {
  const kit = withTestHooks(original);
  const runEffect = (effect: Effect, deps?: readonly unknown[]) => {
    const held = kit.useRef<{ deps?: readonly unknown[] } | null>(null);
    if (held.current && same(held.current.deps, deps)) return;
    held.current = { deps };
    waiting.push(effect);
  };
  const live = {
    useEffect: runEffect,
    useLayoutEffect: runEffect,
    // In the browser, so what the store holds now (not the server's answer).
    // It subscribes once, as some stores only start looking then.
    useSyncExternalStore: (subscribe: (onChange: () => void) => unknown, getSnapshot: () => unknown) => {
      runEffect(() => subscribe(() => {}), []);
      return getSnapshot();
    },
  };
  return { ...kit, ...live, default: { ...kit, ...live } } as unknown as ReactModule;
}

// hooks-kit calls components as functions, so class components (an error
// boundary, say) are drawn through one.
const wrapped = new WeakMap<object, unknown>();
type ClassComponent = (new (props: unknown) => { props: unknown; render(): ReactNode }) & { prototype: { isReactComponent?: unknown } };

export function withClassComponents<T extends Record<string, unknown>>(runtime: T): T {
  const wrap = (type: unknown) => {
    if (typeof type !== "function" || !(type as ClassComponent).prototype?.isReactComponent) return type;
    if (!wrapped.has(type)) {
      const Class = type as ClassComponent;
      wrapped.set(type, function Drawn(props: unknown) {
        const made = new Class(props);
        made.props = props;
        return made.render();
      });
    }
    return wrapped.get(type);
  };
  const changed = Object.entries(runtime).map(([name, value]) =>
    name.startsWith("jsx") && typeof value === "function" ? [name, (type: unknown, ...rest: unknown[]) => value(wrap(type), ...rest)] : [name, value],
  );
  return Object.fromEntries(changed) as T;
}

// --- The device --------------------------------------------------------------------------

export const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
export const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";

export type Device = {
  permission: NotificationPermission;
  subscribed: boolean; // registered for notifications with the browser
  reply: NotificationPermission; // what the person answers when asked
  canNotify: boolean; // whether this browser can do notifications at all
  unreadable: boolean; // reading how notifications stand fails
  stuck: boolean; // turning them off fails
};

const ENDPOINT = "https://web.push.apple.com/test-device";

export function device({
  userAgent = COMPUTER,
  homeScreen = false,
  address = "https://radia.test/",
  ...changes
}: Partial<Device> & { userAgent?: string; homeScreen?: boolean; address?: string } = {}): Device {
  const state: Device = { permission: "default", subscribed: false, reply: "granted", canNotify: true, unreadable: false, stuck: false, ...changes };

  const subscription = {
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
    unsubscribe: async () => {
      if (state.stuck) throw new Error("Can't unsubscribe");
      state.subscribed = false;
      return true;
    },
  };
  const registration = {
    pushManager: {
      getSubscription: async () => (state.subscribed ? subscription : null),
      subscribe: async () => {
        state.subscribed = true;
        return subscription;
      },
    },
  };
  const Notification = {
    get permission() {
      if (state.unreadable) throw new Error("Can't read it");
      return state.permission;
    },
    requestPermission: async () => {
      state.permission = state.reply;
      return state.reply;
    },
  };
  const events = { addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true };
  const storage = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, String(value)),
      removeItem: (key: string) => void kept.delete(key),
      clear: () => kept.clear(),
    };
  };
  const place = { href: address };
  const navigator = {
    userAgent,
    maxTouchPoints: userAgent === IPHONE ? 5 : 0,
    standalone: homeScreen,
    permissions: { query: async () => ({ state: state.permission, ...events }) },
    ...(state.canNotify
      ? {
          serviceWorker: {
            ...events,
            ready: Promise.resolve(registration),
            register: async () => registration,
            getRegistration: async () => registration,
          },
        }
      : {}),
  };
  const document = { ...events, visibilityState: "visible", hidden: false, documentElement: { style: {} } };
  const window = {
    ...events,
    navigator,
    document,
    location: place,
    history: { state: null, replaceState: (_state: unknown, _title: string, to: string) => void (place.href = new URL(to, place.href).href) },
    sessionStorage: storage(),
    localStorage: storage(),
    scrollY: 0,
    matchMedia: (query: string) => ({ ...events, matches: homeScreen && query.includes("standalone") }),
    ...(state.canNotify ? { Notification, PushManager: class {} } : {}),
  };
  vi.stubGlobal("window", window);
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("document", document);
  vi.stubGlobal("sessionStorage", window.sessionStorage);
  vi.stubGlobal("localStorage", window.localStorage);
  vi.stubGlobal("Notification", state.canNotify ? Notification : undefined);
  // Notifications are set up for this database.
  fake().answer("rpc:notification_keys", {
    data: [{ vapid_public_key: "B".repeat(87), vapid_private_key: "v".repeat(43), cron_secret: "s" }],
  });
  return state;
}

// --- The page ----------------------------------------------------------------------------

export async function mount(root: ReactElement) {
  const view = render(root, renderToStaticMarkup);

  // Draws, runs the effects and waits for what they (or a tap) started, until
  // nothing more is waiting. Timers are slow on Windows (about 15ms even for
  // setTimeout(0)), so only every fourth round waits for them (settle() does),
  // and the last is one of those. The others just let promises carry on.
  async function wait() {
    for (let round = 0; round < 12; round += 1) {
      view.tree();
      const effects = waiting;
      waiting = [];
      for (const effect of effects) effect();
      if (round % 4 === 3) await settle();
      else await new Promise((resolve) => setImmediate(resolve));
    }
  }

  // The words as the page is first drawn, before anything has been checked.
  waiting = [];
  const first = words(view.markup());
  await wait();

  const label = (found: Found) => words(renderToStaticMarkup(found.props.children));
  return {
    first,
    text: () => words(view.markup()),
    all: view.all,
    has: (button: string) => view.all((found) => found.type === "button" && label(found) === button).length > 0,
    async tap(button: string) {
      const found = view.find((one) => one.type === "button" && label(one) === button, `the “${button}” button`);
      (found.props.onClick as (e: unknown) => void)(event());
      await wait();
    },
    // Esc, or the phone's back gesture.
    async cancel() {
      const found = view.find((one) => one.type === "dialog", "the setup window");
      (found.props.onCancel as (e: unknown) => void)(event());
      await wait();
    },
  };
}

// --- The account ----------------------------------------------------------------------------

// The account's saved preferences, as my_preferences() gives them.
export function savedPreferences(preferences: Record<string, unknown>) {
  fake().answer("rpc:my_preferences", { data: preferences });
}

// Everything sent to set_my_preference so far, in order, e.g.
// [["notificationsAnswer", "on"]].
export function saves(): [string, unknown][] {
  return fake()
    .callsFor("rpc:set_my_preference")
    .filter((call) => call.method === "rpc")
    .map((call) => {
      const { key, value } = call.args[0] as { key: string; value: unknown };
      return [key, value];
    });
}
