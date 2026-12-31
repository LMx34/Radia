// The round preview button and the Midweek Mix stories' sound in a pretend
// browser page (../mix/page-dom.ts), drawn by the real React, with audio that
// behaves as a phone's does where it matters here:
// - play() takes a while to load (300ms unless a test says otherwise), and
//   can be refused, or find an address that won't play;
// - pause() stops it at once, but its "pause" event comes a moment later, and
//   pausing before it has started makes play() fail with AbortError;
// - a new src starts again from 0 with nothing loaded. Taking the src away
//   does nothing by itself until load() is called.
// Time moves only when a test says so. Importing this file puts it all in
// place, before and after each test, so import it before anything from src/.
import { page, PageElement, PageEvent, pressOn, storage } from "../mix/page-dom";
import { act, createElement, useLayoutEffect, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { StoryAudio, StoryStatus } from "@/features/mix/story-audio";
import type { PreviewButton } from "@/features/pick/preview-button";
import { outlineOf } from "../reactions/markup";

const recorded = vi.hoisted(() => ({ playback: vi.fn(), timing: vi.fn() }));
vi.mock("@/features/analytics/playbacks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/analytics/playbacks")>()),
  recordPlayback: recorded.playback,
}));
vi.mock("@/features/analytics/timing-queue", () => ({
  recordTiming: recorded.timing,
  startTiming: (kind: string, detail: string | null = null) => {
    const started = performance.now();
    return (ok: boolean) => recorded.timing(kind, performance.now() - started, ok, detail);
  },
  sendTimings: () => {},
}));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);

// The pick ID given with each playback counted so far (undefined for none).
export const playbacks = () => recorded.playback.mock.calls.map(([pickId]) => pickId);
// Each timing recorded so far, from the tap, in whole milliseconds.
export const timings = () =>
  recorded.timing.mock.calls.map(([kind, ms, ok, provider]) => ({ kind, ms: Math.round(ms), ok, provider }));
export const timed = (ms: number, ok: boolean, provider: string) => ({ kind: "preview-start", ms, ok, provider });

// --- The phone's audio -------------------------------------------------------

export const LOADS_IN = 300;
export const LENGTH = 30;

export const phone = {
  allowsSound: true,
  // Addresses that won't play, or take their own time to load (or to fail).
  broken: new Set<string>(),
  takes: {} as Record<string, number>,
  // Every audio element made so far.
  players: [] as PhoneAudio[],
};

const PageHTMLElement = globalThis.HTMLElement as unknown as typeof PageElement;

export class PhoneAudio extends PageHTMLElement {
  static readonly HAVE_NOTHING = 0;
  static readonly HAVE_METADATA = 1;
  static readonly HAVE_CURRENT_DATA = 2;
  static readonly HAVE_FUTURE_DATA = 3;
  static readonly HAVE_ENOUGH_DATA = 4;
  paused = true;
  ended = false;
  muted = false;
  readyState = 0;
  duration = NaN;
  // Every play() asked for: the address, and the event being handled at the
  // time (phones only let sound start during a tap).
  readonly plays: { src: string | null; during: string | undefined }[] = [];
  private position = 0;
  private loading: ReturnType<typeof setTimeout> | undefined;
  private promises: { resolve: () => void; reject: (error: unknown) => void }[] = [];

  constructor(src?: string) {
    super("audio");
    phone.players.push(this);
    if (src) this.src = src;
  }

  get src() {
    return this.getAttribute("src") ?? "";
  }
  set src(src: string) {
    this.setAttribute("src", src);
  }
  get preload() {
    return this.getAttribute("preload") ?? "";
  }
  set preload(preload: string) {
    this.setAttribute("preload", preload);
  }
  get currentTime() {
    return this.position;
  }
  set currentTime(seconds: number) {
    this.position = seconds;
    this.ended = false;
    this.later("timeupdate");
  }

  setAttribute(name: string, value: unknown) {
    super.setAttribute(name, value);
    if (name === "src") this.load();
  }

  load() {
    clearTimeout(this.loading);
    this.loading = undefined;
    this.paused = true;
    this.ended = false;
    this.readyState = 0;
    this.duration = NaN;
    this.position = 0;
    this.settle("AbortError");
    this.later("emptied");
    if (this.src) this.later("loadstart");
  }

  play(): Promise<void> {
    this.plays.push({ src: this.getAttribute("src"), during: (globalThis as { event?: { type: string } }).event?.type });
    if (!phone.allowsSound) return Promise.reject(new DOMException("Not without a tap", "NotAllowedError"));
    if (!this.src) return Promise.reject(new DOMException("Nothing to play", "NotSupportedError"));
    if (this.ended) this.currentTime = 0;
    this.paused = false;
    const promise = new Promise<void>((resolve, reject) => this.promises.push({ resolve, reject }));
    if (this.readyState >= PhoneAudio.HAVE_FUTURE_DATA) {
      setTimeout(() => this.sounds(), 1);
    } else {
      this.later("waiting");
      if (this.readyState === 0) this.loading ??= setTimeout(() => this.loaded(), phone.takes[this.src] ?? LOADS_IN);
    }
    return promise;
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    const { promises } = this;
    this.promises = [];
    setTimeout(() => {
      this.say("pause");
      for (const { reject } of promises) reject(new DOMException("Paused first", "AbortError"));
    }, 1);
  }

  // What happens to it, which a test makes happen through `sound` below.
  reaches(seconds: number) {
    this.position = seconds;
    this.say("timeupdate");
  }
  finishes() {
    this.position = this.duration;
    this.ended = true;
    this.paused = true;
    for (const type of ["timeupdate", "pause", "ended"]) this.say(type);
  }
  runsOut() {
    this.readyState = PhoneAudio.HAVE_CURRENT_DATA;
    this.say("waiting");
  }
  catchesUp() {
    this.readyState = PhoneAudio.HAVE_ENOUGH_DATA;
    this.sounds();
  }

  private loaded() {
    this.loading = undefined;
    if (phone.broken.has(this.src)) {
      this.say("error");
      this.settle("NotSupportedError");
      return;
    }
    this.readyState = PhoneAudio.HAVE_ENOUGH_DATA;
    this.duration = LENGTH;
    this.say("canplay");
    this.sounds();
  }
  private sounds() {
    if (this.paused) return;
    this.say("playing");
    this.settle();
  }
  private settle(error?: string) {
    const { promises } = this;
    this.promises = [];
    for (const { resolve, reject } of promises) {
      if (error) reject(new DOMException("It didn't play", error));
      else resolve();
    }
  }
  private say(type: string) {
    this.dispatchEvent(new PageEvent(type, { bubbles: false }));
  }
  private later(type: string) {
    setTimeout(() => this.say(type), 1);
  }
}

Object.assign(globalThis, { HTMLMediaElement: PhoneAudio, HTMLAudioElement: PhoneAudio, Audio: PhoneAudio });
const createOther = page.createElement.bind(page);
page.createElement = (name) => (name === "audio" ? new PhoneAudio() : createOther(name));

// Time going by.
export const wait = (ms = 5) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
// Long enough for anything still on its way to have happened.
export const waitLong = () => wait(5000);

const happens = (what: () => void) =>
  act(async () => {
    what();
    await vi.advanceTimersByTimeAsync(5);
  });
export const sound = {
  reaches: (audio: PhoneAudio, seconds: number) => happens(() => audio.reaches(seconds)),
  finishes: (audio: PhoneAudio) => happens(() => audio.finishes()),
  runsOut: (audio: PhoneAudio) => happens(() => audio.runsOut()),
  catchesUp: (audio: PhoneAudio) => happens(() => audio.catchesUp()),
};

// --- The page ------------------------------------------------------------------

const drawn = new Set<() => Promise<void>>();

export async function draw(first: ReactNode) {
  const holder = page.createElement("div");
  page.body.appendChild(holder);
  const root = createRoot(holder as unknown as Element);
  const redraw = (node: ReactNode) => act(async () => root.render(node));
  const remove = async () => {
    if (!drawn.delete(remove)) return;
    await act(async () => root.unmount());
    page.body.removeChild(holder);
  };
  drawn.add(remove);
  await redraw(first);
  return { holder, redraw, remove };
}

export const tapOn = (element: PageElement) => act(async () => pressOn(element));

const SYMBOLS: Record<string, StoryStatus> = {
  "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z": "playing",
  "M12 3a9 9 0 1 0 9 9": "loading",
  "M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z": "stopped",
};
// What a play button shows, by its symbol. Its label has to agree.
export function statusOn(button: PageElement, song: string): StoryStatus {
  const status = SYMBOLS[button.querySelector("path")?.getAttribute("d") ?? ""];
  expect(button.getAttribute("aria-label")).toBe(status === "stopped" ? `Play a 30-second preview of ${song}` : `Pause the preview of ${song}`);
  return status;
}

// How much of a play button's ring is filled, from 0 to 1, and whether the
// filled part can be seen.
export function ringOn(button: PageElement) {
  const ring = button.querySelectorAll("circle").at(-1)!;
  const [length, gap] = ["stroke-dasharray", "stroke-dashoffset"].map((name) => Number(ring.getAttribute(name)));
  return { filled: Math.round((1 - gap / length) * 1000) / 1000, seen: Number(ring.getAttribute("stroke-opacity")) > 0 };
}

export const outlineFor = (element: PageElement) => outlineOf({ tag: "", attributes: {}, children: [element.outline()] });

// --- A visit to the app --------------------------------------------------------

// The app opened afresh: nothing has played yet, and the stories have no
// audio element until something needs it.
export async function visit() {
  vi.resetModules();
  const { PreviewButton } = await import("@/features/pick/preview-button");
  const stories = await import("@/features/mix/story-audio");
  return {
    ...stories,
    PreviewButton,
    openButton: (props: Partial<ButtonProps> = {}) => openButton(PreviewButton, props),
    openStories: () => openStories(stories),
  };
}

export const SONG = "Nightcall by Kavinsky";
export const APPLE = "https://audio.example/nightcall.m4a";
export const DEEZER = "/api/previews/deezer/123";

type ButtonProps = ComponentProps<typeof PreviewButton>;
async function openButton(Button: typeof PreviewButton, props: Partial<ButtonProps>) {
  let given: ButtonProps = { sources: [APPLE, DEEZER], song: SONG, ...props };
  const { holder, redraw, remove } = await draw(createElement(Button, given));
  const button = () => holder.querySelector("button")!;
  return {
    holder,
    button,
    audio: holder.querySelector("audio") as PhoneAudio,
    tap: () => tapOn(button()),
    status: () => statusOn(button(), given.song),
    ring: () => ringOn(button()),
    change: (changes: Partial<ButtonProps>) => {
      given = { ...given, ...changes };
      return redraw(createElement(Button, given));
    },
    remove,
  };
}

type Hooks = Pick<typeof import("@/features/mix/story-audio"), "useStoryAudio" | "useStoryAudioElement">;

// The stories' sound, as the pop-out has it. `onDraw` is told what the hooks
// gave each time it's drawn.
function StoriesSound({ hooks, onDraw }: { hooks: Hooks; onDraw: (audio: StoryAudio, element: PhoneAudio) => void }) {
  const { useStoryAudio, useStoryAudioElement } = hooks;
  const ref = useStoryAudioElement();
  const audio = useStoryAudio(ref);
  useLayoutEffect(() => onDraw(audio, ref.current as unknown as PhoneAudio));
  return null;
}

async function openStories(hooks: Hooks) {
  const last = {} as { sound: StoryAudio; element: PhoneAudio };
  // Every status it has shown, without repeats.
  const statuses: StoryStatus[] = [];
  const onDraw = (sound: StoryAudio, element: PhoneAudio) => {
    Object.assign(last, { sound, element });
    if (statuses.at(-1) !== sound.status) statuses.push(sound.status);
  };
  const { remove } = await draw(createElement(StoriesSound, { hooks, onDraw }));
  return {
    audio: last.element,
    status: () => last.sound.status,
    muted: () => last.sound.muted,
    statuses,
    start: (...given: Parameters<StoryAudio["start"]>) => act(async () => last.sound.start(...given)),
    // Tapping play or pause.
    tap: () => act(async () => last.sound.toggle()),
    stop: () => act(async () => last.sound.stop()),
    setMuted: (muted: boolean) => act(async () => last.sound.setMuted(muted)),
    // For what has to happen at once, rather than after a wait.
    sound: () => last.sound,
    remove,
  };
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] });
  Object.assign(phone, { allowsSound: true, broken: new Set(), takes: {}, players: [] });
  storage.clear();
  recorded.playback.mockReset();
  recorded.timing.mockReset();
  vi.stubGlobal("fetch", async () => Response.json({}));
});

afterEach(async () => {
  for (const remove of [...drawn]) await remove();
  vi.useRealTimers();
});
