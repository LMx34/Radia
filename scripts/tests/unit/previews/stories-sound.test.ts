// The sound of the Midweek Mix's stories (src/features/mix/story-audio.ts),
// beyond what it shares with the round button (./playing-a-preview.test.ts):
// starting by itself, attempts that are overtaken, stopping, muting, how far
// through it is, and the one audio element kept for the visit.
import { APPLE, DEEZER, LOADS_IN, phone, type PhoneAudio, playbacks, sound, timed, timings, visit, wait, waitLong } from "./phone-kit";
import { act } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { MUTE_KEY } from "@/features/mix/mute";
import { page, storage } from "../mix/page-dom";

const SOURCES = [APPLE, DEEZER];
const NEXT = ["https://audio.example/ribs.m4a", "/api/previews/deezer/456"];
const tried = (audio: PhoneAudio) => audio.plays.map(({ src }) => src);
const open = async () => (await visit()).openStories();

async function playing(sources = SOURCES) {
  const stories = await open();
  await stories.start(sources);
  await waitLong();
  expect(stories.status()).toBe("playing");
  return stories;
}

describe("starting a story's preview", () => {
  it("replaces the one playing, going straight to loading without showing stopped", async () => {
    const stories = await playing();
    await sound.reaches(stories.audio, 12);
    stories.statuses.length = 0;
    await stories.start(NEXT);
    expect(stories.status()).toBe("loading");
    await waitLong();
    expect(stories.statuses).toEqual(["loading", "playing"]);
    expect(stories.audio.getAttribute("src")).toBe(NEXT[0]);
    expect(stories.audio.currentTime).toBe(0);
  });

  it("plays the same song from the beginning again, without showing stopped", async () => {
    const stories = await playing();
    await sound.reaches(stories.audio, 12);
    stories.statuses.length = 0;
    await stories.start(SOURCES);
    await waitLong();
    expect(stories.statuses).toEqual(["loading", "playing"]);
    expect(stories.audio.currentTime).toBe(0);
    expect(stories.audio.paused).toBe(false);
  });

  it("starts with a new story's first address, whichever worked for the last", async () => {
    phone.broken.add(APPLE);
    const stories = await playing();
    await stories.start(NEXT);
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE, DEEZER, NEXT[0]]);
  });

  it("just stops when there are no addresses", async () => {
    const stories = await playing();
    await stories.start([]);
    await waitLong();
    expect([stories.audio.paused, stories.status()]).toEqual([true, "stopped"]);
    await stories.tap();
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE]);
    expect(stories.status()).toBe("stopped");
  });
});

describe("a slow attempt that's been overtaken", () => {
  it("changes and records nothing once a newer one has started", async () => {
    phone.takes[APPLE] = 1000;
    const stories = await open();
    await stories.start(SOURCES);
    await wait(400);
    await stories.start(NEXT);
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE, NEXT[0]]);
    expect(stories.statuses).toEqual(["stopped", "loading", "playing"]);
    expect(timings()).toEqual([timed(LOADS_IN, true, "itunes")]);
    expect(playbacks()).toEqual([]);
  });

  it("doesn't go on to its next address when the first fails after a newer one has started", async () => {
    phone.broken.add(APPLE);
    const stories = await open();
    await stories.start(SOURCES);
    // Overtaken just as the first address is found not to play.
    await act(async () => {
      vi.advanceTimersByTime(LOADS_IN);
      stories.sound().start(NEXT);
    });
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE, NEXT[0]]);
    expect(stories.statuses).toEqual(["stopped", "loading", "playing"]);
    expect(timings()).toEqual([timed(LOADS_IN, true, "itunes")]);
  });

  it("changes and records nothing once it's been stopped", async () => {
    const stories = await open();
    await stories.start(SOURCES);
    await wait(100);
    await stories.stop();
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE]);
    expect(stories.statuses).toEqual(["stopped", "loading", "stopped"]);
    expect(stories.audio.paused).toBe(true);
    expect(timings()).toEqual([]);
    expect(playbacks()).toEqual([]);
  });

  it("records nothing when a tap on play is overtaken by the next story", async () => {
    phone.allowsSound = false;
    const stories = await open();
    await stories.start(SOURCES, { tapped: false });
    await waitLong();
    phone.allowsSound = true;
    await stories.tap();
    await wait(100);
    await stories.start(NEXT, { tapped: false });
    await waitLong();
    expect(stories.status()).toBe("playing");
    expect(playbacks()).toEqual([]);
    expect(timings()).toEqual([]);
  });
});

describe("what's recorded when a story starts by itself", () => {
  it("is never a playback, tapped or not", async () => {
    const stories = await playing();
    await stories.start(NEXT, { tapped: false });
    await waitLong();
    await stories.start(NEXT);
    await waitLong();
    expect(stories.status()).toBe("playing");
    expect(playbacks()).toEqual([]);
  });

  it.each([
    ["plays", () => {}, "playing"],
    ["is refused", () => void (phone.allowsSound = false), "stopped"],
    ["finds nothing that plays", () => void phone.broken.add(APPLE).add(DEEZER), "stopped"],
  ])("isn't timed without a tap when it %s", async (_what, prepare, status) => {
    prepare();
    const stories = await open();
    await stories.start(SOURCES, { tapped: false });
    await waitLong();
    expect(stories.status()).toBe(status);
    expect(timings()).toEqual([]);
  });

  it("times and counts the tap on play after it was refused", async () => {
    phone.allowsSound = false;
    const stories = await open();
    await stories.start(SOURCES, { tapped: false });
    await waitLong();
    phone.allowsSound = true;
    await stories.tap();
    await waitLong();
    expect(timings()).toEqual([timed(LOADS_IN, true, "itunes")]);
    expect(playbacks()).toEqual([undefined]);
  });

  it("times a different song though the last had loaded, but not the same song again", async () => {
    const stories = await playing();
    await stories.start(SOURCES);
    await waitLong();
    expect(timings()).toHaveLength(1);
    phone.takes[NEXT[0]] = 450;
    await stories.start(NEXT);
    await waitLong();
    expect(timings()).toEqual([timed(LOADS_IN, true, "itunes"), timed(450, true, "itunes")]);
  });
});

describe("play and pause, and stop", () => {
  it("do nothing on a tap with no addresses", async () => {
    const stories = await open();
    await stories.tap();
    await waitLong();
    expect(stories.audio.plays).toEqual([]);
    expect(stories.statuses).toEqual(["stopped"]);
  });

  it("pause, let go of the address and forget the addresses when stopped", async () => {
    const stories = await playing();
    await stories.stop();
    await wait();
    expect(stories.audio.paused).toBe(true);
    expect(stories.audio.hasAttribute("src")).toBe(false);
    expect(stories.status()).toBe("stopped");
    await stories.tap();
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE]);
    expect(stories.status()).toBe("stopped");
  });
});

describe("muting", () => {
  it("silences and unsilences the preview at once, without pausing it", async () => {
    const stories = await playing();
    expect([stories.muted(), stories.audio.muted]).toEqual([false, false]);
    await stories.setMuted(true);
    expect([stories.muted(), stories.audio.muted]).toEqual([true, true]);
    await stories.setMuted(false);
    expect([stories.muted(), stories.audio.muted]).toEqual([false, false]);
    await wait();
    expect([stories.audio.paused, stories.status()]).toEqual([false, "playing"]);
  });

  it("is remembered on this device, for the next visit's stories", async () => {
    const stories = await open();
    await stories.setMuted(true);
    expect(storage.getItem(MUTE_KEY)).toBe("1");
    await stories.remove();
    const later = await open();
    expect(later.muted()).toBe(true);
    await later.start(SOURCES);
    expect(later.audio.muted).toBe(true);
    await later.setMuted(false);
    expect(storage.getItem(MUTE_KEY)).toBeNull();
    await later.start(NEXT);
    expect(later.audio.muted).toBe(false);
  });

  const refuse = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  it.each([
    ["can't be reached", { configurable: true, get: refuse }],
    ["refuses everything", { configurable: true, value: { getItem: refuse, setItem: refuse, removeItem: refuse } }],
  ])("is remembered for each start of the visit when storage %s", async (_what, blocked) => {
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
    Object.defineProperty(globalThis, "localStorage", blocked);
    onTestFinished(() => void Object.defineProperty(globalThis, "localStorage", before));
    const stories = await open();
    expect(stories.muted()).toBe(false);
    await stories.setMuted(true);
    await stories.start(SOURCES);
    expect([stories.muted(), stories.audio.muted]).toEqual([true, true]);
    await waitLong();
    await stories.setMuted(false);
    await stories.start(NEXT);
    expect([stories.muted(), stories.audio.muted]).toEqual([false, false]);
  });
});

describe("watching how far through it is", () => {
  it("tells the listener straight away, then whenever it changes", async () => {
    const stories = await playing();
    await sound.reaches(stories.audio, 7.5);
    const listener = vi.fn();
    stories.sound().watchProgress(listener);
    expect(listener.mock.calls).toEqual([[0.25]]);
    await sound.reaches(stories.audio, 15);
    expect(listener).toHaveBeenLastCalledWith(0.5);
    await sound.finishes(stories.audio);
    expect(listener).toHaveBeenLastCalledWith(1);
    await stories.start(NEXT);
    await wait();
    expect(listener).toHaveBeenLastCalledWith(0);
  });

  it("tells it 0 before anything has played, and again once stopped", async () => {
    const stories = await open();
    const listener = vi.fn();
    stories.sound().watchProgress(listener);
    expect(listener.mock.calls).toEqual([[0]]);
    await stories.start(SOURCES);
    await waitLong();
    await sound.reaches(stories.audio, 15);
    expect(listener).toHaveBeenLastCalledWith(0.5);
    await stories.stop();
    await wait();
    expect(listener).toHaveBeenLastCalledWith(0);
  });

  it("tells it nothing after it stops listening, while others still hear", async () => {
    const stories = await playing();
    const [gone, still] = [vi.fn(), vi.fn()];
    const stopListening = stories.sound().watchProgress(gone);
    stories.sound().watchProgress(still);
    stopListening();
    gone.mockClear();
    await sound.reaches(stories.audio, 15);
    await sound.finishes(stories.audio);
    await stories.start(NEXT);
    await waitLong();
    expect(gone).not.toHaveBeenCalled();
    expect(still).toHaveBeenCalledWith(0.5);
  });
});

describe("the one audio element", () => {
  it("is used for the whole visit, and never appears on the page", async () => {
    const app = await visit();
    app.primeStoryAudio();
    const first = await app.openStories();
    await first.start(SOURCES);
    await waitLong();
    expect(page.querySelectorAll("audio")).toEqual([]);
    await first.remove();
    const second = await app.openStories();
    await second.start(NEXT);
    await waitLong();
    expect(second.audio).toBe(first.audio);
    expect(phone.players).toEqual([first.audio]);
    expect(page.querySelectorAll("audio")).toEqual([]);
  });

  it("stops when the pop-out goes away", async () => {
    const stories = await playing();
    await stories.remove();
    expect(stories.audio.paused).toBe(true);
  });

  it("stays stopped when the pop-out goes away while it's still loading", async () => {
    const stories = await open();
    await stories.start(SOURCES);
    await wait(100);
    await stories.remove();
    await waitLong();
    expect(stories.audio.paused).toBe(true);
    expect(tried(stories.audio)).toEqual([APPLE]);
    expect([timings(), playbacks()]).toEqual([[], []]);
  });
});

describe("readying the sound from a tap (primeStoryAudio)", () => {
  const WAV = /^data:audio\/wav;base64,/;

  it("plays a moment of silence during the tap itself, on the stories' element", async () => {
    const app = await visit();
    app.primeStoryAudio();
    expect(phone.players).toHaveLength(1);
    const [audio] = phone.players;
    expect(tried(audio)).toEqual([expect.stringMatching(WAV)]);
    expect([audio.paused, audio.muted]).toEqual([false, false]);
    // A real sound file, and every sample of it silent (8-bit silence is 128).
    const file = Buffer.from(audio.src.replace(WAV, ""), "base64");
    expect(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 12)).toBe("RIFFWAVE");
    const samples = file.subarray(file.indexOf("data") + 8);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every((sample) => sample === 128)).toBe(true);
    await waitLong();
    const stories = await app.openStories();
    expect(stories.audio).toBe(audio);
    await stories.start(SOURCES, { tapped: false });
    await waitLong();
    expect([stories.status(), audio.getAttribute("src")]).toEqual(["playing", APPLE]);
  });

  it("is muted if you've muted the stories", async () => {
    storage.setItem(MUTE_KEY, "1");
    (await visit()).primeStoryAudio();
    expect(phone.players.map((audio) => [audio.plays.length, audio.muted])).toEqual([[1, true]]);
  });

  it("leaves a post's preview playing", async () => {
    const app = await visit();
    const button = await app.openButton();
    await button.tap();
    await waitLong();
    await act(async () => app.primeStoryAudio());
    await waitLong();
    expect(phone.players).toHaveLength(2); // the silence did play, on its own element
    expect(phone.players[1].plays).toHaveLength(1);
    expect([button.audio.paused, button.status()]).toEqual([false, "playing"]);
  });

  it("leaves a story that's already playing alone", async () => {
    const app = await visit();
    const stories = await app.openStories();
    await stories.start(SOURCES);
    await waitLong();
    await sound.reaches(stories.audio, 12);
    await act(async () => app.primeStoryAudio());
    await waitLong();
    expect(tried(stories.audio)).toEqual([APPLE]);
    expect([stories.audio.getAttribute("src"), stories.audio.currentTime, stories.status()]).toEqual([APPLE, 12, "playing"]);
  });

  it("records nothing, and never throws when the phone refuses", async () => {
    phone.allowsSound = false;
    const app = await visit();
    expect(() => app.primeStoryAudio()).not.toThrow();
    await waitLong(); // a refusal nobody caught would fail the run
    expect(phone.players[0].plays).toHaveLength(1);
    expect([timings(), playbacks()]).toEqual([[], []]);
  });

  it("does nothing on the server", async () => {
    const app = await visit();
    vi.stubGlobal("window", undefined);
    expect(() => app.primeStoryAudio()).not.toThrow();
    expect(phone.players).toEqual([]);
  });
});
