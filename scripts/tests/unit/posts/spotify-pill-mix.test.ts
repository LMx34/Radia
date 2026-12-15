// The "Open in Spotify" pill with and without mixAnswerId
// (src/features/posts/spotify-pill.tsx). In the Midweek Mix player it's given
// the answer's id, and each counted click (a tap, Ctrl/⌘-click or Enter, and
// a middle-click) calls recordMixSpotifyOpen(answerId) and the existing
// recordSpotifyOpen(), once each, without stopping or delaying the link. On a
// Feed post (no mixAnswerId) it calls only recordSpotifyOpen(), as before.
//
// There's no browser here, so React's hooks are swapped for plain stand-ins
// and the pill is called as a function: its tree is walked to find the <a>,
// whose event handlers are fired in the order a browser fires them.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordSpotifyOpen = vi.hoisted(() => vi.fn());
const recordMixSpotifyOpen = vi.hoisted(() => vi.fn());
const recordMixListen = vi.hoisted(() => vi.fn());
const recordMixOpen = vi.hoisted(() => vi.fn());
const recordPlayback = vi.hoisted(() => vi.fn());
vi.mock("@/features/analytics/spotify-opens", () => ({ recordSpotifyOpen }));
vi.mock("@/features/analytics/mix-events", () => ({ recordMixSpotifyOpen, recordMixListen, recordMixOpen }));
vi.mock("@/features/analytics/playbacks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/analytics/playbacks")>()),
  recordPlayback,
}));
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

const HREF = "https://open.spotify.com/track/7KXjTSCq5nL1LoYtL7XAwS";
const SONG = "HUMBLE. by Kendrick Lamar";
const ANSWER_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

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

function pillLink(props: { mixAnswerId?: string } = {}): ReactElement<Props> {
  const link = find(SpotifyPill({ href: HREF, song: SONG, ...props }) as ReactNode, "a");
  expect(link, "the Spotify pill should draw an <a>").not.toBeNull();
  return link!;
}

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
  { type: button === 0 ? "click" : "auxclick", fields: { button, ...keys } },
];
const tap = () => pressSequence(0);
const middleClick = () => pressSequence(1);
const rightClick = () => pressSequence(2);
const ctrlClick = () => pressSequence(0, { ctrlKey: true });
const enterPress = () => [
  { type: "keydown", fields: { key: "Enter", button: 0, detail: 0 } },
  { type: "click", fields: { button: 0, detail: 0 } },
  { type: "keyup", fields: { key: "Enter", button: 0, detail: 0 } },
];

const prevented = (events: { prevented: boolean; type: string }[]) => events.filter((event) => event.prevented).map((event) => event.type);

beforeEach(() => {
  recordSpotifyOpen.mockReset();
  recordMixSpotifyOpen.mockReset();
  recordMixListen.mockReset();
  recordMixOpen.mockReset();
  recordPlayback.mockReset();
});

describe("the pill in the Midweek Mix player (with mixAnswerId)", () => {
  it("records a mix Spotify open for that answer and an overall Spotify open, once each, for a tap", () => {
    const events = fire(pillLink({ mixAnswerId: ANSWER_ID }), tap());
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID]]);
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(prevented(events)).toEqual([]);
  });

  it("records both, once each, for a middle-click, and doesn't stop it", () => {
    const events = fire(pillLink({ mixAnswerId: ANSWER_ID }), middleClick());
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID]]);
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(prevented(events)).toEqual([]);
  });

  it("records both, once each, for a Ctrl-click and for Enter", () => {
    const link = pillLink({ mixAnswerId: ANSWER_ID });
    const events = [...fire(link, ctrlClick()), ...fire(link, enterPress())];
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID], [ANSWER_ID]]);
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(2);
    expect(prevented(events)).toEqual([]);
  });

  it("records once per click: three clicks record three of each", () => {
    const link = pillLink({ mixAnswerId: ANSWER_ID });
    fire(link, tap());
    fire(link, tap());
    fire(link, middleClick());
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID], [ANSWER_ID], [ANSWER_ID]]);
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(3);
  });

  it("records nothing for a right-click, which doesn't open the link", () => {
    const link = pillLink({ mixAnswerId: ANSWER_ID });
    fire(link, rightClick());
    expect(recordMixSpotifyOpen).not.toHaveBeenCalled();
    expect(recordSpotifyOpen).not.toHaveBeenCalled();
    fire(link, tap());
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID]]);
  });

  it("never records a playback, a mix listen or a mix open", () => {
    fire(pillLink({ mixAnswerId: ANSWER_ID }), tap());
    expect(recordMixSpotifyOpen).toHaveBeenCalledTimes(1);
    expect(recordPlayback).not.toHaveBeenCalled();
    expect(recordMixListen).not.toHaveBeenCalled();
    expect(recordMixOpen).not.toHaveBeenCalled();
  });

  it("draws the same link as without it: same address, new tab and words", () => {
    const withId = renderToStaticMarkup(SpotifyPill({ href: HREF, song: SONG, mixAnswerId: ANSWER_ID }) as ReactNode);
    const without = renderToStaticMarkup(SpotifyPill({ href: HREF, song: SONG }) as ReactNode);
    expect(withId).toBe(without);
    // And the mix open is still recorded by the same pill.
    fire(pillLink({ mixAnswerId: ANSWER_ID }), tap());
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID]]);
  });
});

describe("the pill on a Feed post (no mixAnswerId)", () => {
  it("records only an overall Spotify open, never a mix one, while the mix player's records both", () => {
    fire(pillLink(), tap());
    fire(pillLink(), middleClick());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(2);
    expect(recordMixSpotifyOpen).not.toHaveBeenCalled();

    fire(pillLink({ mixAnswerId: ANSWER_ID }), tap());
    expect(recordSpotifyOpen).toHaveBeenCalledTimes(3);
    expect(recordMixSpotifyOpen.mock.calls).toEqual([[ANSWER_ID]]);
  });
});
