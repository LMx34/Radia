"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { PreviewPlayer, progressOf, type PreviewStatus } from "@/features/previews/player";
import { readMuted, writeMuted } from "./mute";

// The stories' sound, as on Instagram: each answer's preview starts by
// itself, and muting (remembered on this device) keeps it going silently.
//
// One audio element serves every answer, so the preview can be started
// straight from the tap that opens the stories or moves to the next answer:
// phones only let sound start from a tap, and only on an element that has
// started from one. It's kept for the whole visit (useStoryAudioElement), so
// a tap on the Feed's story bar can start it (primeStoryAudio) before the
// pop-out has even loaded. If the phone still refuses, the preview waits for
// a tap on the play button.
//
// How a preview is played, and what's counted and timed for the admin centre,
// is the same as for every other preview (src/features/previews/player.ts).
// Starting by itself isn't a playback (nobody chose to play it).

export type StoryStatus = PreviewStatus;

export type StoryAudio = {
  status: StoryStatus;
  muted: boolean;
  // Plays these sources from the start (the first that works), stopping
  // whatever was playing. An empty list just stops. `tapped` (true unless
  // said otherwise): it comes from a tap, so the admin centre times it from
  // here. The stories opened at someone's answer start without a tap of their
  // own (the tap was on the Feed, before the pop-out loaded), so that start
  // isn't timed at all, whether it plays or the phone refuses.
  start: (sources: string[], options?: { tapped?: boolean }) => void;
  // Pauses, or carries on (from the start once it's finished).
  toggle: () => void;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  // Calls `listener` with how far through the preview is (0 to 1) whenever
  // that changes; returns the function that stops listening.
  watchProgress: (listener: (progress: number) => void) => () => void;
};

const PROGRESS_EVENTS = ["timeupdate", "loadstart", "emptied", "ended"] as const;

// The stories' audio element, made the first time it's needed in the browser
// and kept for the rest of the visit. It isn't drawn on the page.
let element: HTMLAudioElement | null = null;

function storyElement(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!element) {
    element = new Audio();
    element.preload = "none";
  }
  return element;
}

// For the panel: a ref to that element (empty on the server).
export function useStoryAudioElement(): RefObject<HTMLAudioElement | null> {
  return useState(() => ({ current: storyElement() }))[0];
}

// A twentieth of a second of silence (a WAV file, 8-bit, 8kHz).
const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${"gICA".repeat(133)}`;

// Called from a tap that will open the stories once the pop-out has loaded
// (on the Feed's story bar): by the time the stories start their preview the
// tap is long over, so this plays a moment of silence on their element from
// the tap itself, which is what lets an iPhone play it later. Anything
// already playing on it is left alone.
export function primeStoryAudio() {
  const audio = storyElement();
  if (!audio || !audio.paused) return;
  // Muted if you've muted the stories, so the silence doesn't interrupt
  // anything else playing on the phone. Otherwise it may pause music playing
  // in another app, as the stories' preview would a moment later. The bar
  // can't know whether that answer has a preview (it's looked up when the
  // stories load), so this happens even for one that turns out to have none.
  audio.muted = readMuted(storage());
  audio.src = SILENCE;
  void audio.play().catch(() => {});
}

export function useStoryAudio(audioRef: RefObject<HTMLAudioElement | null>): StoryAudio {
  const [status, setStatus] = useState<StoryStatus>("stopped");
  const [player] = useState(() => new PreviewPlayer(setStatus));
  const [muted, setMutedState] = useState(() => readMuted(storage()));
  // Muted as last set here (null: as stored on the device).
  const mutedNow = useRef<boolean | null>(null);

  // Silence when the pop-out goes away.
  useEffect(() => {
    if (audioRef.current) return player.attach(audioRef.current);
  }, [audioRef, player]);

  const start = useCallback(
    (sources: string[], options?: { tapped?: boolean }) => {
      if (audioRef.current) audioRef.current.muted = mutedNow.current ?? readMuted(storage());
      player.start(sources, options);
    },
    [audioRef, player],
  );
  const toggle = useCallback(() => void player.toggle(), [player]);
  const stop = useCallback(() => player.stop(), [player]);

  const setMuted = useCallback(
    (value: boolean) => {
      mutedNow.current = value;
      setMutedState(value);
      writeMuted(storage(), value);
      if (audioRef.current) audioRef.current.muted = value;
    },
    [audioRef],
  );

  const watchProgress = useCallback(
    (listener: (progress: number) => void) => {
      const audio = audioRef.current;
      if (!audio) return () => {};
      const update = () => listener(progressOf(audio));
      for (const type of PROGRESS_EVENTS) audio.addEventListener(type, update);
      update();
      return () => {
        for (const type of PROGRESS_EVENTS) audio.removeEventListener(type, update);
      };
    },
    [audioRef],
  );

  return { status, muted, start, toggle, stop, setMuted, watchProgress };
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
