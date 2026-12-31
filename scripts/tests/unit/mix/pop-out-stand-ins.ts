// Stand-ins for the tests that use the whole Midweek Mix pop-out (see
// ./pop-out.ts): the stories' sound, and what's recorded for the admin centre.
import { useSyncExternalStore } from "react";
import { vi } from "vitest";
import type { StoryAudio, StoryStatus } from "@/features/mix/story-audio";

export const recordMixOpen = vi.fn<(promptId: string) => void>();
export const recordMixListen = vi.fn<(answerId: string) => void>();
export const recordMixSpotifyOpen = vi.fn<(answerId: string) => void>();

// The stories' sound, as the real one behaves (src/features/mix/
// story-audio.ts): starting loads the sources, and stopping lets them go.
// Nothing plays until a test says so (see `sound` in ./pop-out.ts). `during` is
// the event being handled as it was started, if any: phones only let sound
// start from inside a tap, not just after one.
export type Start = { sources: string[]; tapped: boolean; during: string | undefined };
const FRESH = { status: "stopped" as StoryStatus, muted: false, progress: 0, loaded: [] as string[] };
export const state = { ...FRESH, starts: [] as Start[], toggles: 0 };
const listeners = new Set<() => void>();
const watchers = new Set<(progress: number) => void>();

export function change(next: Partial<typeof FRESH>) {
  Object.assign(state, next);
  listeners.forEach((listener) => listener());
  watchers.forEach((watcher) => watcher(state.progress));
}

export function resetSound() {
  Object.assign(state, FRESH, { starts: [], toggles: 0 });
  listeners.clear();
  watchers.clear();
}

const start: StoryAudio["start"] = (sources, { tapped = true } = {}) => {
  const { event } = globalThis as { event?: { type: string } };
  state.starts.push({ sources, tapped, during: event?.type });
  change({ loaded: sources, status: sources.length ? "loading" : "stopped", progress: 0 });
};
const stop = () => change({ loaded: [], status: "stopped", progress: 0 });
const toggle = () => {
  state.toggles += 1;
  change({ status: state.status === "stopped" ? "playing" : "stopped" });
};
const setMuted = (muted: boolean) => change({ muted });
const watchProgress: StoryAudio["watchProgress"] = (listener) => {
  watchers.add(listener);
  listener(state.progress);
  return () => void watchers.delete(listener);
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const element = { current: null };
export const storyAudio = {
  primeStoryAudio: () => {},
  useStoryAudioElement: () => element,
  useStoryAudio: (): StoryAudio => {
    const status = useSyncExternalStore(subscribe, () => state.status);
    const muted = useSyncExternalStore(subscribe, () => state.muted);
    return { status, muted, start, toggle, stop, setMuted, watchProgress };
  },
};
