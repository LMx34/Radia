// The preview button and listens (src/features/pick/preview-button.tsx): a
// fresh play (from the start, or again after it finished) tells
// recordPlayback() the button's pickId, so a post's preview records a listen.
// Resuming part-way through, or pausing at 0s and playing again, doesn't
// count again. Without a pickId (Home's own upcoming pick) no ID is sent.
//
// There's no browser here, so React's hooks are swapped for plain stand-ins
// and the button is called as a function: its tree is walked to find the
// <audio> (whose ref gets a pretend audio element) and the <button> (whose
// onClick is the tap).
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordPlayback = vi.hoisted(() => vi.fn());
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

const { PreviewButton } = await import("@/features/pick/preview-button");

const PICK_ID = "33333333-3333-4333-8333-333333333333";
const SOURCES = ["https://audio.example/apple.m4a", "/api/previews/deezer/123"];

// A pretend <audio>: play() starts it (or fails, if told to), pause() stops it.
function fakeAudio({ failFirst = false } = {}) {
  let attempts = 0;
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
      attempts += 1;
      if (failFirst && attempts === 1) throw new DOMException("Can't play this", "NotSupportedError");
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

// Draws a preview button and gives back its tap and its pretend audio.
function button(props: { pickId?: string }, audio = fakeAudio()) {
  const tree = PreviewButton({ sources: SOURCES, song: "HUMBLE. by Kendrick Lamar", ...props }) as ReactNode;
  const audioElement = find(tree, "audio");
  const buttonElement = find(tree, "button");
  if (!audioElement || !buttonElement) throw new Error("Test set-up: no <audio> or <button> in the preview button.");
  const ref = audioElement.props.ref as { current: unknown } | ((element: unknown) => void);
  if (typeof ref === "function") ref(audio);
  else ref.current = audio;
  const onClick = buttonElement.props.onClick as () => unknown;
  return { audio, tap: async () => void (await onClick()) };
}

beforeEach(() => {
  vi.stubGlobal("HTMLMediaElement", { HAVE_NOTHING: 0, HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, HAVE_FUTURE_DATA: 3, HAVE_ENOUGH_DATA: 4 });
  recordPlayback.mockReset();
});

describe("a preview button with a pick ID (a post's)", () => {
  it("passes the pick ID to recordPlayback on a fresh play", async () => {
    const { tap } = button({ pickId: PICK_ID });
    await tap();
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID]]);
  });

  it("doesn't record again when resuming part-way through", async () => {
    const { audio, tap } = button({ pickId: PICK_ID });
    await tap();
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID]]);
    audio.pause();
    audio.currentTime = 12.4;
    await tap();
    expect(audio.paused).toBe(false);
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID]]);
  });

  it("doesn't record again after pausing at 0s and playing again", async () => {
    const { audio, tap } = button({ pickId: PICK_ID });
    await tap();
    audio.pause();
    audio.currentTime = 0;
    await tap();
    expect(audio.paused).toBe(false);
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID]]);
  });

  it("records again, with the pick ID, when played again after it finished", async () => {
    const { audio, tap } = button({ pickId: PICK_ID });
    await tap();
    audio.pause();
    audio.ended = true;
    audio.currentTime = 30;
    await tap();
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID], [PICK_ID]]);
  });

  it("records once, with the pick ID, when the first source fails and the next one plays", async () => {
    const audio = fakeAudio({ failFirst: true });
    const { tap } = button({ pickId: PICK_ID }, audio);
    await tap();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(recordPlayback.mock.calls).toEqual([[PICK_ID]]);
  });
});

describe("a preview button without a pick ID (Home's)", () => {
  it("records a playback with no ID, while a post's button records its ID", async () => {
    const home = button({});
    await home.tap();
    expect(recordPlayback).toHaveBeenCalledTimes(1);
    expect(recordPlayback.mock.calls[0][0]).toBeUndefined();

    const post = button({ pickId: PICK_ID });
    await post.tap();
    expect(recordPlayback).toHaveBeenCalledTimes(2);
    expect(recordPlayback.mock.calls[1]).toEqual([PICK_ID]);
  });
});
