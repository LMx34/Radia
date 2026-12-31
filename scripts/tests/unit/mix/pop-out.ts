// The Midweek Mix pop-out in a pretend browser page (./page-dom.ts), drawn by
// the real React, for tests that tap their way round it:
//
//   const mix = await openMix({ answers: [SAM, RILEY] });
//   await mix.tap(mix.cd("Sam"));
//   expect(mix.story()).toBe("Sam, 1 of 2");
//
// Only the edges are stood in for: the server actions, the stories' sound,
// what's recorded for the admin centre, Next's links and pictures, the
// slide-up sheet, the song search's requests and the clock (which starts at
// the mix's own `now`, and moves only when a test says so). Importing this
// file puts them all in place, before and after each test, so import it before
// anything from src/.
import { page, device, PageElement, PageEvent, pressOn, sounds, storage, write } from "./page-dom";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { saveMixCaption, setMixLike, submitMixAnswer } from "@/features/mix/actions";
import { MixBackContext, type StepBack } from "@/features/mix/back";
import type { LoadedMix } from "@/features/mix/load";
import type { AnswerDetails, LoadedRack, RackComment, RackLike } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import type { RackAnswer } from "@/features/mix/rack";
import { markMixViewed, postMixComment } from "@/features/mix/view-actions";
import type { SongSummary } from "@/lib/music/service";
import { testUser } from "../support/user";
import { COVER, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { change, resetSound, state } from "./pop-out-stand-ins";
import { at, rackAnswer } from "./rack-kit";

vi.mock("@/features/mix/actions", () => ({ submitMixAnswer: vi.fn(), saveMixCaption: vi.fn(), setMixLike: vi.fn() }));
vi.mock("@/features/mix/view-actions", () => ({ postMixComment: vi.fn(), markMixViewed: vi.fn() }));
vi.mock("@/features/mix/story-audio", async () => (await import("./pop-out-stand-ins")).storyAudio);
vi.mock("@/features/analytics/mix-events", async () => {
  const { recordMixOpen, recordMixListen, recordMixSpotifyOpen } = await import("./pop-out-stand-ins");
  return { recordMixOpen, recordMixListen, recordMixSpotifyOpen };
});
vi.mock("@/features/analytics/spotify-opens", () => ({ recordSpotifyOpen: () => {} }));
vi.mock("@/features/analytics/timing-queue", () => ({ recordTiming: () => {}, startTiming: () => () => {}, sendTimings: () => {} }));
vi.mock("@/features/analytics/playbacks", () => ({ isFreshPlay: () => true, recordPlayback: () => {} }));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => ({ ...(await import("../reactions/stand-ins")).navigation, usePathname: () => "/mix" }));
vi.mock("@/components/bottom-sheet", async () => (await import("../reactions/stand-ins")).bottomSheet);

export const submitted = vi.mocked(submitMixAnswer);
export const captionSaved = vi.mocked(saveMixCaption);
export const markedViewed = vi.mocked(markMixViewed);
export const posted = vi.mocked(postMixComment);

export const CLOSES = Date.parse(PROMPT.closes_at!);

// --- People and songs --------------------------------------------------------

export const YOU = { id: testUser.id, name: "Test Person", photo: null };
// In rack order: yours, then Sam, Riley and Alex.
export const YOURS = rackAnswer("a-you", { userId: YOU.id, name: YOU.name, title: "Mr. Brightside", artist: "The Killers", createdAt: at(6), mine: true });
export const SAM = rackAnswer("a-sam", { userId: "u-sam", name: "Sam", photo: "sam/face.jpg", title: "Nightcall", artist: "Kavinsky", createdAt: at(2), albumArt: COVER });
export const RILEY = rackAnswer("a-riley", { userId: "u-riley", name: "Riley", title: "Midnight City", artist: "M83", createdAt: at(3), explicit: true });
export const ALEX = rackAnswer("a-alex", { userId: "u-alex", name: "Alex", title: "Ribs", artist: "Lorde", createdAt: at(4), albumArt: COVER });

export const previewOf = (answer: RackAnswer) => [`https://audio.example/${answer.id}.m4a`, `/api/previews/deezer/${answer.id}`];
const detailsOf = (answers: RackAnswer[]): Record<string, AnswerDetails> =>
  Object.fromEntries(
    answers.map((answer) => [
      answer.id,
      { caption: `Why ${answer.name} chose it`, previewSources: previewOf(answer), spotifyUrl: `https://open.spotify.com/track/${answer.trackId}` },
    ]),
  );

export const comment = (id: string, on: RackAnswer, name: string, body: string, hour: number, parentId: string | null = null): RackComment => ({
  id,
  answerId: on.id,
  authorId: `u-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: at(hour),
  parentId,
  gif: null,
});
export const like = (on: RackAnswer, name: string, hour: number): RackLike => ({
  answerId: on.id,
  userId: `u-${name.toLowerCase()}`,
  name,
  photo: null,
  likedAt: at(hour),
});

// What the song search finds: "olivia" and "lorde", each two songs.
const song = (id: string, title: string, artists: string, changes: Partial<SongSummary> = {}): SongSummary => ({
  id,
  title,
  artists,
  album: `${artists}’s album`,
  coverSmallUrl: `https://i.scdn.co/image/${id}`,
  explicit: false,
  ...changes,
});
export const VAMPIRE = song("T-VAMPIRE", "vampire", "Olivia Rodrigo", { explicit: true });
export const DEJA_VU = song("T-DEJA-VU", "deja vu", "Olivia Rodrigo", { coverSmallUrl: null });
export const ROYALS = song("T-ROYALS", "Royals", "Lorde");
export const TEAM = song("T-TEAM", "Team", "Lorde");
const FOUND: Record<string, SongSummary[]> = { olivia: [VAMPIRE, DEJA_VU], lorde: [ROYALS, TEAM] };

// --- The stories' sound ----------------------------------------------------------

export const sound = {
  // What it has been asked to start, in order.
  starts: () => state.starts,
  // What it has ready to play, or is playing (nothing once stopped).
  loaded: () => state.loaded,
  toggles: () => state.toggles,
  // The preview that was starting is now playing, or has stopped.
  plays: (progress = 0) => act(async () => change({ status: "playing", progress })),
  stops: () => act(async () => change({ status: "stopped" })),
  mutes: () => act(async () => change({ muted: true })),
};

// --- The page ----------------------------------------------------------------------

const words = (element: PageElement): string => {
  const read = (node: { childNodes: unknown[]; textContent: string }): string =>
    node.childNodes.length ? ` ${(node.childNodes as (typeof node)[]).map(read).join("")} ` : node.textContent;
  return read(element).replace(/\s+/g, " ").trim();
};

// Out of sight: in something with Tailwind's "hidden" class, or `hidden`.
const isShown = (element: PageElement) => {
  for (let at: PageElement | null = element; at; at = at.parentElement) {
    if (at.classes.includes("hidden") || at.hasAttribute("hidden")) return false;
  }
  return true;
};

let root: Root | null = null;
let container: PageElement | null = null;

// Draws something on the page. The helpers below look at what's shown (not
// what's hidden), and each does what a person would, then waits for the page
// to catch up.
export async function show(draw: () => ReactNode) {
  if (root) await tidy();
  const holder = page.createElement("div");
  page.body.appendChild(holder);
  const made = createRoot(holder as unknown as Element);
  root = made;
  container = holder;
  const redraw = () => act(async () => made.render(draw()));
  await redraw();

  const all = (selector: string) => holder.querySelectorAll(selector).filter(isShown);
  const one = (selector: string, what = selector): PageElement => {
    const found = all(selector);
    expect(found.length, `how many of ${what} are showing`).toBe(1);
    return found[0];
  };
  const named = (name: string) => all("button").filter((button) => (button.getAttribute("aria-label") ?? words(button)) === name);
  const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  return {
    root: holder,
    redraw,
    all,
    one,
    has: (selector: string) => all(selector).length > 0,
    words: () => words(holder),
    wordsOf: words,
    // A button by its words or label.
    button: (name: string) => {
      const found = named(name);
      expect(found.length, `how many “${name}” buttons are showing`).toBe(1);
      return found[0];
    },
    hasButton: (name: string) => named(name).length > 0,
    // Time going by.
    wait: settle,
    tap: async (element: PageElement, how?: { x?: number; keepsFocus?: boolean }) => {
      expect(isShown(element) && holder.contains(element), "what's tapped is showing").toBe(true);
      await act(async () => pressOn(element, how));
    },
    focus: (element: PageElement) => act(async () => (element as unknown as HTMLElement).focus()),
    blur: () => act(async () => (page.activeElement as unknown as HTMLElement).blur()),
    hasFocus: (element: PageElement) => page.activeElement === element,
    write: (element: PageElement, value: string) => act(async () => write(element, value)),
    // A key pressed wherever the focus is.
    key: (key: string) => act(async () => void page.activeElement.dispatchEvent(new PageEvent("keydown", { key }))),
    outline: () => holder.outline(),
  };
}

async function tidy() {
  const [drawn, holder] = [root, container];
  root = null;
  container = null;
  await act(async () => unfinished.forEach((giveUp) => giveUp()));
  unfinished.clear();
  await act(async () => drawn?.unmount());
  if (holder) page.body.removeChild(holder);
}

type Ready = Extract<LoadedMix, { status: "ready" }>;
type Given = {
  mix?: LoadedMix; // instead of the one below
  now?: number; // the server's clock (Wednesday noon, while it's open)
  answer?: Ready["answer"]; // yours
  answers?: RackAnswer[] | "error" | null; // everyone's (null: no rack at all)
  comments?: RackComment[];
  likes?: RackLike[];
  details?: Record<string, Partial<AnswerDetails>>; // changes to what's known about each
  person?: string;
  add?: boolean;
};

// The pop-out's contents, under a heading and inside something that can be
// told how to go back, as MixPopout does.
export async function openMix(given: Given = {}) {
  let now: Given = given;
  let stepBack: StepBack | null = null;
  const register = (step: StepBack | null) => {
    stepBack = step;
  };
  const mixOf = ({ mix, now = WEDNESDAY_NOON, answer = null }: Given): LoadedMix => mix ?? { status: "ready", prompt: PROMPT, answer, now };
  // Kept while the page isn't refreshed, as what the server sent is.
  const propsOf = (one: Given) => {
    const { answers = [SAM, RILEY, ALEX], comments = [], likes = [], details = {}, person, add } = one;
    const mix = mixOf(one);
    const list = Array.isArray(answers) ? answers : [];
    const known = detailsOf(list);
    for (const [id, changes] of Object.entries(details)) known[id] = { ...known[id], ...changes };
    const rack: LoadedRack =
      answers === "error" ? { status: "error" } : { status: "ready", answers: list, comments, likes, you: YOU, now: one.now ?? WEDNESDAY_NOON };
    return { mix, ...(answers === null ? {} : { rack, details: known }), person, add };
  };
  const first = mixOf(given);
  vi.setSystemTime(first.status === "ready" ? first.now : WEDNESDAY_NOON);
  let props = propsOf(given);

  const screen = await show(() =>
    createElement(
      "main",
      { "data-mix-popout": "" },
      createElement("h2", { tabIndex: -1 }, "Midweek Mix"),
      createElement(MixBackContext, { value: register }, createElement(MixPanel, props)),
    ),
  );
  // The record slides out just after the stories open.
  await screen.wait(20);

  const { all, one, tap, write: typeIn, wordsOf } = screen;
  const panel = () => {
    const [found] = screen.root.querySelectorAll("[data-view]");
    return found;
  };
  const captionBox = () => one('textarea[name="caption"]', "the caption box");
  return {
    ...screen,
    // The page refreshing with something new from the server.
    refresh: async (changes: Given) => {
      now = { ...now, ...changes };
      props = propsOf(now);
      await screen.redraw();
    },
    // Which view it is, and its outermost element.
    view: () => panel().getAttribute("data-view"),
    panel,
    // The pop-out's back arrow: whether the panel stepped back by itself.
    back: async () => {
      let caught = false;
      await act(async () => void (caught = stepBack?.() ?? false));
      return caught;
    },

    // The rack.
    hasRack: () => screen.has('[data-part="rack"]'),
    cd: (names: string) => {
      const found = all('[data-part="cd"]').filter((cd) => (cd.getAttribute("aria-label") ?? "").includes(`, ${names}, `));
      expect(found.length, `how many CDs are from ${names}`).toBe(1);
      return found[0];
    },
    addYours: () => one('[data-part="add-yours"]', "the blank CD"),

    // The song search.
    searchBox: () => one('input[type="search"]', "the search box"),
    isSearching: () => screen.has('input[type="search"]'),
    // Types a search and waits for its results.
    search: async (query: string) => {
      await typeIn(one('input[type="search"]', "the search box"), query);
      await screen.wait(400);
    },
    results: () => all("li button[aria-pressed]").map(wordsOf),
    result: (song: SongSummary) => {
      const found = all("li button[aria-pressed]").filter((row) => wordsOf(row).includes(song.title));
      expect(found.length, `how many results are ${song.title}`).toBe(1);
      return found[0];
    },
    chosen: () => all('li button[aria-pressed="true"]').map(wordsOf),
    captionBox,
    count: () => {
      const id = captionBox().getAttribute("aria-describedby");
      const count = one(`#${id}`, "the caption's count");
      return { text: wordsOf(count), rose: count.classes.includes("text-rose-tint-text") };
    },
    submit: () => one('button[type="submit"]', "the button that sends it"),
    // Messages said out loud at once (an answer that wasn't saved, on any
    // view but the search), and the one in the caption's form.
    alerts: () => all('[role="alert"]').map(wordsOf),
    formMessage: () => wordsOf(one('form [aria-live="polite"]', "the form's message")),

    // The stories.
    story: () => {
      if (!screen.has('[data-part="player"]')) return null;
      const said = wordsOf(one('p[aria-live="polite"][class="sr-only"]', "whose answer it is"));
      return said.replace("’s answer", "").replace("Your answer", "You");
    },
    // A tap on the story itself, on its left or right half.
    tapHalf: (half: "left" | "right", how: { keepsFocus?: boolean } = {}) =>
      tap(one('[data-part="player"]'), { x: half === "left" ? 60 : 330, ...how }),
    scroller: () => one("[data-pull-scroll]", "the part that scrolls"),
    commentBox: () => one('textarea[name="body"]', "the comment box"),
  };
}
export type Mix = Awaited<ReturnType<typeof openMix>>;

// A save that's still on its way, until a test finishes it (or ends). React
// holds back every later save on the page while one is unfinished, so none is
// ever left behind.
const unfinished = new Set<() => void>();
export function waiting<T extends object>() {
  let settle: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => (settle = resolve));
  const giveUp = () => settle({} as T);
  unfinished.add(giveUp);
  return {
    promise,
    finish: async (value: T) => {
      unfinished.delete(giveUp);
      await act(async () => settle(value));
    },
  };
}

// What a form sent, by name.
export const sent = (form: FormData) => Object.fromEntries(form);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ now: WEDNESDAY_NOON, toFake: ["Date", "setTimeout", "clearTimeout"] });
  Object.assign(device, { touch: false, reducedMotion: false });
  storage.clear();
  sounds.length = 0;
  resetSound();
  submitted.mockReset().mockResolvedValue({ saved: true });
  captionSaved.mockReset().mockResolvedValue({ saved: true });
  markedViewed.mockReset().mockResolvedValue({ ok: true });
  posted.mockReset().mockResolvedValue({});
  vi.mocked(setMixLike).mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", async (address: string) => {
    const query = new URL(address, "https://radia.test").searchParams.get("q") ?? "";
    if (!address.startsWith("/api/search?")) throw new Error(`Nothing in these tests answers ${address}.`);
    return Response.json({ tracks: FOUND[query.toLowerCase()] ?? [] });
  });
});

afterEach(async () => {
  await tidy();
  vi.useRealTimers();
});
