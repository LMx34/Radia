// A post's "Open in Spotify" pill (src/features/posts/spotify-pill.tsx): the
// same link as before (same markup and attributes, new tab, no delay), which
// now also calls recordSpotifyOpen() once for each click, middle-click,
// Ctrl/⌘-click or Enter, without ever stopping the link from opening. The
// preview's play button records a playback, never a Spotify open.
//
// There's no browser here, so React's hooks are swapped for plain stand-ins
// and the components are called as functions: their trees are walked to find
// the <a> (whose event handlers are fired in the order a browser fires them)
// and, for the preview, the <audio> and <button>.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordSpotifyOpen = vi.hoisted(() => vi.fn());
const recordPlayback = vi.hoisted(() => vi.fn());
vi.mock("@/features/analytics/spotify-opens", () => ({ recordSpotifyOpen }));
vi.mock("@/features/analytics/playbacks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/analytics/playbacks")>()),
  recordPlayback,
}));
vi.mock("@/features/analytics/timing-queue", () => ({ recordTiming: () => {} }));
vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  return {
    ...original,
    useRef: <T,>(initial: T) => ({ current: initial }),
    useState: <T,>(initial: T | (() => T)) => [typeof initial === "function" ? (initial as () => T)() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useInsertionEffect: () => {},
    useCallback: <T,>(callback: T) => callback,
    useMemo: <T,>(make: () => T) => make(),
    useId: () => "test-id",
  };
});

const { SpotifyPill } = await import("@/features/posts/spotify-pill");
const { PreviewButton } = await import("@/features/pick/preview-button");

const HREF = "https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS";
const SONG = "HUMBLE. by Kendrick Lamar";

// The pill exactly as PostCard drew it before this change (for HREF and SONG).
const TODAYS_MARKUP =
  `<a href="${HREF}" target="_blank" rel="noopener noreferrer" data-action="spotify" class="ml-auto inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line-strong pr-3 pl-1.5 text-[0.8125rem] font-medium text-text transition hover:border-focus hover:bg-surface-raised active:scale-95">` +
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="size-5"><circle cx="12" cy="12" r="12" fill="#1ed760"></circle>` +
  `<g fill="none" stroke="#000" stroke-linecap="round"><path d="M5.6 9.3c4-1.2 9-.8 12.8 1.4" stroke-width="2.2"></path>` +
  `<path d="M6.4 12.6c3.4-.9 7.6-.6 10.6 1.2" stroke-width="1.9"></path><path d="M7.3 15.8c2.8-.7 6-.5 8.6 1" stroke-width="1.6"></path></g></svg>` +
  `Open in Spotify<span class="sr-only">: ${SONG}</span></a>`;

type Props = Record<string, unknown> & { children?: ReactNode };

// Walks the tree (calling any function components on the way) for the first
// element of a given tag.
function find(node: ReactNode, tag: string): ReactElement<Props> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, tag);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Props>(node)) return null;
  if (node.type === tag) return node;
  if (typeof node.type === "function") return find((node.type as (props: Props) => ReactNode)(node.props), tag);
  return find(node.props.children, tag);
}

// The pill's <a>.
function pillLink(href = HREF, song = SONG): ReactElement<Props> {
  const link = find(SpotifyPill({ href, song }) as ReactNode, "a");
  expect(link, "the Spotify pill should draw an <a>").not.toBeNull();
  return link!;
}

// A pretend browser event, recording whether anything stopped the link.
function pretendEvent(type: string, fields: Record<string, unknown> = {}) {
  const event = {
    type,
    button: 0,
    buttons: 0,
    detail: 1,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    key: undefined as string | undefined,
    defaultPrevented: false,
    prevented: false,
    preventDefault() {
      event.prevented = true;
      event.defaultPrevented = true;
    },
    isDefaultPrevented: () => event.prevented,
    stopPropagation() {},
    isPropagationStopped: () => false,
    persist() {},
    currentTarget: { href: HREF, target: "_blank" },
    target: { href: HREF, target: "_blank" },
    nativeEvent: undefined as unknown,
    ...fields,
  };
  event.nativeEvent = event;
  return event;
}

const HANDLERS: Record<string, string> = {
  pointerdown: "onPointerDown",
  mousedown: "onMouseDown",
  pointerup: "onPointerUp",
  mouseup: "onMouseUp",
  click: "onClick",
  auxclick: "onAuxClick",
  keydown: "onKeyDown",
  keyup: "onKeyUp",
};

// Fires the events a browser fires, in order, at whichever handlers the <a>
// has, and gives back the events (to check none was stopped).
function fire(link: ReactElement<Props>, events: { type: string; fields?: Record<string, unknown> }[]) {
  const fired = events.map(({ type, fields }) => pretendEvent(type, fields));
  for (const event of fired) {
    const handler = link.props[HANDLERS[event.type]];
    if (typeof handler === "function") (handler as (event: unknown) => void)(event);
  }
  return fired;
}

const pressSequence = (button: number, keys: Record<string, unknown> = {}) => [
  { type: "pointerdown", fields: { button, buttons: button === 1 ? 4 : 1, ...keys } },
  { type: "mousedown", fields: { button, buttons: button === 1 ? 4 : 1, ...keys } },
  { type: "pointerup", fields: { button, ...keys } },
  { type: "mouseup", fields: { button, ...keys } },
  // A primary button gives a click; the middle button gives an auxclick.
  { type: button === 0 ? "click" : "auxclick", fields: { button, ...keys } },
];
const tap = () => pressSequence(0);
const middleClick = () => pressSequence(1);
const ctrlClick = () => pressSequence(0, { ctrlKey: true });
const metaClick = () => pressSequence(0, { metaKey: true });
const enterPress = () => [
  { type: "keydown", fields: { key: "Enter", button: 0, detail: 0 } },
  // A browser turns Enter on a link into a click.
  { type: "click", fields: { button: 0, detail: 0 } },
  { type: "keyup", fields: { key: "Enter", button: 0, detail: 0 } },
];

beforeEach(() => {
  vi.stubGlobal("HTMLMediaElement", { HAVE_NOTHING: 0, HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, HAVE_FUTURE_DATA: 3, HAVE_ENOUGH_DATA: 4 });
  recordSpotifyOpen.mockReset();
  recordPlayback.mockReset();
});

describe("the Open in Spotify pill's link", () => {
  it("draws exactly the same link as before: same address, new tab, attributes, logo and words", () => {
    expect(renderToStaticMarkup(SpotifyPill({ href: HREF, song: SONG }) as ReactNode)).toBe(TODAYS_MARKUP);
  });

  it("uses the address and song it's given", () => {
    const href = "https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b";
    const markup = renderToStaticMarkup(SpotifyPill({ href, song: "Blinding Lights by The Weeknd" }) as ReactNode);
    expect(markup).toContain(`href="${href}"`);
    expect(markup).toContain('<span class="sr-only">: Blinding Lights by The Weeknd</span>');
    expect(markup).toContain('data-action="spotify"');
    expect(markup).toContain('target="_blank"');
  });
});

describe("tapping the Open in Spotify pill", () => {
  it("records one Spotify open for a tap, and doesn't stop the link opening", () => {
    const events = fire(pillLink(), tap());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(events.filter((event) => event.prevented).map((event) => event.type)).toEqual([]);
  });

  it("records one Spotify open for a middle-click, and doesn't stop it", () => {
    const events = fire(pillLink(), middleClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(events.filter((event) => event.prevented).map((event) => event.type)).toEqual([]);
  });

  it("records one Spotify open for a Ctrl-click or a ⌘-click, and doesn't stop them", () => {
    const ctrl = fire(pillLink(), ctrlClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    const meta = fire(pillLink(), metaClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(2);
    expect([...ctrl, ...meta].filter((event) => event.prevented).map((event) => event.type)).toEqual([]);
  });

  it("records one Spotify open for Enter on the pill, not two", () => {
    const events = fire(pillLink(), enterPress());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(events.filter((event) => event.prevented).map((event) => event.type)).toEqual([]);
  });

  it("records once per click: three taps record three opens", () => {
    const link = pillLink();
    fire(link, tap());
    fire(link, tap());
    fire(link, middleClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(3);
  });

  it("records the open straight away, with nothing about the song or post", () => {
    fire(pillLink(), tap());
    expect(recordSpotifyOpen.mock.calls).toEqual([[]]);
  });

  it("never records a playback", () => {
    fire(pillLink(), tap());
    fire(pillLink(), middleClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(2);
    expect(recordPlayback).not.toHaveBeenCalled();
  });
});

// A pretend <audio> that plays straight away.
function fakeAudio() {
  const audio = {
    paused: true,
    ended: false,
    currentTime: 0,
    duration: 30,
    readyState: 0,
    src: "",
    getAttribute: (name: string) => (name === "src" ? audio.src || null : null),
    setAttribute: (name: string, value: string) => {
      if (name === "src") audio.src = value;
    },
    removeAttribute: (name: string) => {
      if (name === "src") audio.src = "";
    },
    load: () => {},
    play: vi.fn(async () => {
      audio.paused = false;
      audio.ended = false;
      audio.readyState = 4;
    }),
    pause: () => {
      audio.paused = true;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return audio;
}

describe("the preview's play button", () => {
  it("records a playback but no Spotify open, while the pill records an open and no playback", async () => {
    const tree = PreviewButton({
      sources: ["https://audio.example/apple.m4a"],
      song: SONG,
      pickId: "33333333-3333-4333-8333-333333333333",
    }) as ReactNode;
    const audioElement = find(tree, "audio");
    const buttonElement = find(tree, "button");
    if (!audioElement || !buttonElement) throw new Error("Test set-up: no <audio> or <button> in the preview button.");
    const ref = audioElement.props.ref as { current: unknown } | ((element: unknown) => void);
    const audio = fakeAudio();
    if (typeof ref === "function") ref(audio);
    else ref.current = audio;
    await (buttonElement.props.onClick as () => unknown)();

    expect(audio.paused).toBe(false);
    expect(recordPlayback).toHaveBeenCalledTimes(1);
    expect(recordSpotifyOpen).not.toHaveBeenCalled();

    fire(pillLink(), tap());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(recordPlayback).toHaveBeenCalledTimes(1);
  });
});
