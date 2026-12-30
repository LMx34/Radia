// Recording Midweek Mix events for the admin centre, from the pop-out:
// - opening it (MixPanel in src/features/mix/panel.tsx, what the pop-out
//   shows) while the current prompt is taking answers calls
//   recordMixOpen(promptId) once for that opening, whether or not you've
//   answered; after it has closed, or with no prompt (or an error), nothing;
// - the stories (PlayerView in src/features/mix/player-view.tsx) call
//   recordMixListen(answerId) once the answer's preview is playing (the
//   stories' sound, StoryAudio, says "playing"), but not while it's loading
//   or stopped. The playback count (recordPlayback) is left alone;
// - the stories' "Open in Spotify" pill is given the answer's id
//   (SpotifyPill's mixAnswerId), so its taps count as mix Spotify opens (the
//   pill's own behaviour is in posts/spotify-pill-mix.test.ts).
//
// There's no browser here: each is rendered to markup with React's effects
// collected instead of run, then every effect is run once, as when the
// pop-out first appears. Effects that need a browser (window, document,
// requestAnimationFrame) fail quietly here and are ignored; only what was
// recorded is checked. The device's clock is set to the mix's own `now`.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { AnswerDetails, LoadedRack } from "@/features/mix/load-rack";
import type { RackAnswer } from "@/features/mix/rack";
import type { StoryAudio, StoryStatus } from "@/features/mix/story-audio";
import { answerRow, SATURDAY_MORNING, ITUNES, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

const recordMixOpen = vi.hoisted(() => vi.fn());
const recordMixListen = vi.hoisted(() => vi.fn());
const recordMixSpotifyOpen = vi.hoisted(() => vi.fn());
const recordPlayback = vi.hoisted(() => vi.fn());
const pills = vi.hoisted(() => [] as Record<string, unknown>[]);
const effects = vi.hoisted(() => [] as (() => unknown)[]);

vi.mock("@/features/analytics/mix-events", () => ({ recordMixOpen, recordMixListen, recordMixSpotifyOpen }));
vi.mock("@/features/analytics/playbacks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/analytics/playbacks")>()),
  recordPlayback,
}));
vi.mock("@/features/analytics/timing-queue", () => ({ recordTiming: () => {} }));
// The pill is swapped for a marker that remembers what it was given.
vi.mock("@/features/posts/spotify-pill", async () => {
  const { createElement: make } = await import("react");
  return {
    SpotifyPill: (props: Record<string, unknown>) => {
      pills.push(props);
      return make("a", { href: props.href, "data-action": "spotify" }, "Open in Spotify");
    },
  };
});
// Effects are collected, to be run once after rendering.
vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  const collect = (effect: () => unknown) => {
    effects.push(effect);
  };
  return { ...original, useEffect: collect, useLayoutEffect: collect };
});
vi.mock("next/link", async () => {
  const { createElement: make } = await import("react");
  return {
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => make("a", { href, ...rest }, children),
  };
});
vi.mock("next/navigation", async (importOriginal) => {
  const { Redirect } = await import("../support/next");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
    usePathname: () => "/mix",
    useSearchParams: () => new URLSearchParams(),
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    notFound: () => {
      throw new Error("notFound");
    },
  };
});

const { MixPanel } = await import("@/features/mix/panel");
const { PlayerView } = await import("@/features/mix/player-view");

// Runs every collected effect once (in the order React would), ignoring any
// that need a browser.
function runEffects() {
  const toRun = effects.splice(0);
  for (const effect of toRun) {
    try {
      effect();
    } catch {
      // Needs a browser: not what's being checked here.
    }
  }
}

beforeEach(() => {
  recordMixOpen.mockReset();
  recordMixListen.mockReset();
  recordMixSpotifyOpen.mockReset();
  recordPlayback.mockReset();
  pills.length = 0;
  effects.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

// --- Opening the pop-out ------------------------------------------------------

type Ready = Extract<LoadedMix, { status: "ready" }>;
const ready = (changes: Partial<Ready> = {}): LoadedMix => ({
  status: "ready",
  prompt: PROMPT,
  answer: null,
  answerers: [],
  now: WEDNESDAY_NOON,
  ...changes,
});

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const rackOf = (answers: RackAnswer[], now: number): LoadedRack => ({ status: "ready", answers, comments: [], likes: [], you: YOU, now });

// Shows the pop-out's panel, as it appears when the pop-out opens.
function open(mix: LoadedMix, rack?: LoadedRack) {
  if (mix.status === "ready") vi.useFakeTimers({ now: mix.now, toFake: ["Date"] });
  renderToStaticMarkup(createElement(MixPanel, rack ? { mix, rack } : { mix }));
  runEffects();
}

describe("opening the Midweek Mix pop-out", () => {
  it("records one open of the current prompt while it's taking answers, before you've answered", () => {
    open(ready());
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id]]);
  });

  it("records one open while it's taking answers after you've answered too", () => {
    const yours = rackAnswer("you", { userId: testUser.id, mine: true, createdAt: at(1) });
    open(ready({ answer: answerRow() }), rackOf([yours], WEDNESDAY_NOON));
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id]]);
  });

  it("records an open just after it opens, and just before it closes", () => {
    open(ready({ now: Date.parse(PROMPT.opens_at!) + 1000 }));
    open(ready({ now: Date.parse(PROMPT.closes_at!) - 1000 }));
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id], [PROMPT.id]]);
  });

  it("records the open of whichever prompt is current", () => {
    const other = { ...PROMPT, id: "6c1d7b4f-2a3e-4d4c-8b9f-8e7d6c5b4a32", prompt: "A song for a rainy Sunday" };
    open(ready({ prompt: other }));
    expect(recordMixOpen.mock.calls).toEqual([[other.id]]);
  });

  it("records nothing once the prompt has closed, whether you answered or not (while it records one while open)", () => {
    open(ready({ now: SATURDAY_MORNING }));
    const yours = rackAnswer("you", { userId: testUser.id, mine: true, createdAt: at(1) });
    open(ready({ now: SATURDAY_MORNING, answer: answerRow() }), rackOf([yours], SATURDAY_MORNING));
    open(ready({ now: Date.parse(PROMPT.closes_at!) }));
    expect(recordMixOpen).not.toHaveBeenCalled();
    open(ready());
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id]]);
  });

  it("records nothing with no prompt yet, or when the mix couldn't load (while it records one while open)", () => {
    open({ status: "empty" });
    open({ status: "error" });
    expect(recordMixOpen).not.toHaveBeenCalled();
    open(ready());
    expect(recordMixOpen.mock.calls).toEqual([[PROMPT.id]]);
  });

  it("records no listen, Spotify open or playback just by opening", () => {
    open(ready());
    expect(recordMixOpen).toHaveBeenCalledTimes(1);
    expect(recordMixListen).not.toHaveBeenCalled();
    expect(recordMixSpotifyOpen).not.toHaveBeenCalled();
    expect(recordPlayback).not.toHaveBeenCalled();
  });
});

// --- The stories ----------------------------------------------------------------

const SAM = rackAnswer("a1111111-1111-4111-8111-111111111111", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2) });
const ALEX = rackAnswer("a2222222-2222-4222-8222-222222222222", { userId: "user-alex", name: "Alex", trackId: "T-ALEX", createdAt: at(3) });
const QUEUE = [SAM, ALEX];
const DETAILS: Record<string, AnswerDetails> = Object.fromEntries(
  QUEUE.map((answer) => [answer.id, { caption: null, previewSources: [ITUNES], spotifyUrl: `https://open.spotify.com/track/${answer.trackId}` }]),
);

// The stories' sound, as the player sees it.
function audioThatIs(status: StoryStatus): StoryAudio {
  return {
    status,
    muted: false,
    start: () => {},
    toggle: () => {},
    stop: () => {},
    setMuted: () => {},
    watchProgress: (listener) => {
      listener(status === "playing" ? 0.2 : 0);
      return () => {};
    },
  };
}

function showStory(index: number, status: StoryStatus) {
  vi.useFakeTimers({ now: WEDNESDAY_NOON, toFake: ["Date"] });
  renderToStaticMarkup(
    createElement(PlayerView, {
      queue: QUEUE,
      index,
      details: DETAILS,
      comments: [],
      likes: [],
      you: YOU,
      prompt: PROMPT,
      now: WEDNESDAY_NOON,
      audio: audioThatIs(status),
      onIndex: () => {},
      onRack: () => {},
      onShown: () => {},
    }),
  );
  runEffects();
}

describe("the stories' previews", () => {
  it("record a listen of the answer whose preview is playing", () => {
    showStory(0, "playing");
    expect(recordMixListen).toHaveBeenCalled();
    expect(new Set(recordMixListen.mock.calls.map((call) => JSON.stringify(call)))).toEqual(new Set([JSON.stringify([SAM.id])]));
  });

  it("record a listen of the next answer once its preview plays", () => {
    showStory(1, "playing");
    expect(recordMixListen).toHaveBeenCalled();
    expect(new Set(recordMixListen.mock.calls.map((call) => JSON.stringify(call)))).toEqual(new Set([JSON.stringify([ALEX.id])]));
  });

  it("record no listen while the preview is still loading or is stopped (but do once it plays)", () => {
    showStory(0, "loading");
    showStory(0, "stopped");
    expect(recordMixListen).not.toHaveBeenCalled();
    showStory(0, "playing");
    expect(recordMixListen).toHaveBeenCalled();
  });

  it("leave the playback count alone: a listen is never a playback", () => {
    showStory(0, "playing");
    expect(recordMixListen).toHaveBeenCalled();
    expect(recordPlayback).not.toHaveBeenCalled();
  });

  it("record no mix open or Spotify open by playing", () => {
    showStory(0, "playing");
    expect(recordMixListen).toHaveBeenCalled();
    expect(recordMixOpen).not.toHaveBeenCalled();
    expect(recordMixSpotifyOpen).not.toHaveBeenCalled();
  });
});

describe("the stories' Open in Spotify pill", () => {
  it("is given the answer's id, so its taps count as mix Spotify opens", () => {
    showStory(0, "stopped");
    expect(pills.map((props) => props.mixAnswerId)).toEqual([SAM.id]);
    pills.length = 0;
    showStory(1, "playing");
    expect(pills.map((props) => props.mixAnswerId)).toEqual([ALEX.id]);
  });

  it("still links to the answer's song on Spotify", () => {
    showStory(1, "stopped");
    expect(pills.map((props) => [props.href, props.mixAnswerId])).toEqual([[DETAILS[ALEX.id].spotifyUrl, ALEX.id]]);
  });
});
