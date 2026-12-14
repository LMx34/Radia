"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isFreshPlay, recordPlayback } from "@/features/analytics/playbacks";
import { recordTiming } from "@/features/analytics/timing-queue";
import { previewProvider } from "@/features/pick/preview-button";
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
// For the admin centre, as with every other preview: how long from the tap
// to the sound is timed whenever it had to load, and a tap on play that
// starts it from the beginning counts as a playback once it plays. Starting
// by itself isn't a playback (nobody chose to play it).

export type StoryStatus = "stopped" | "loading" | "playing";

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

// HTMLMediaElement.HAVE_FUTURE_DATA: enough loaded to start at once.
const HAVE_FUTURE_DATA = 3;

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
  const [muted, setMutedState] = useState(() => readMuted(storage()));
  // Each start (or resume) gets a number, so a slow attempt that's been
  // overtaken by a newer one gives up quietly.
  const run = useRef(0);
  // While an attempt is starting, the "pause" from the preview it replaced
  // isn't news.
  const starting = useRef(false);
  const sources = useRef<string[]>([]);
  // Muted as last set here (null: as stored on the device).
  const mutedNow = useRef<boolean | null>(null);
  // The source of this answer's that last played, if one has: a tap resumes
  // it; otherwise a tap tries them all again from the first.
  const worked = useRef<number | null>(null);

  // Tries the sources in turn from `from`. `counts`: this is a tap on play
  // from the beginning, a playback once it plays. `tapped`: it comes from a
  // tap, so it's timed (see `start`).
  const tryFrom = useCallback(
    async (audio: HTMLAudioElement, list: string[], from: number, mine: number, counts: boolean, tapped: boolean) => {
      starting.current = true;
      const started = performance.now();
      // Timed when it has to load: not enough of it loaded yet, or (below) a
      // different source, such as the next answer's song.
      let timed = tapped && audio.readyState < HAVE_FUTURE_DATA;
      try {
        for (let index = from; index < list.length; index += 1) {
          if (run.current !== mine) return;
          if (audio.getAttribute("src") !== list[index]) {
            audio.src = list[index];
            timed = tapped;
          }
          try {
            await audio.play();
            worked.current = index;
            if (counts) recordPlayback();
            if (timed) recordTiming("preview-start", performance.now() - started, true, previewProvider(list[index]));
            return;
          } catch (error) {
            if (run.current !== mine) return;
            // Paused before it started, or the phone won't play it without a
            // tap: wait for the play button. Anything else means this source
            // can't be played: try the next.
            if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) {
              setStatus("stopped");
              if (timed && error.name === "NotAllowedError") {
                recordTiming("preview-start", performance.now() - started, false, previewProvider(list[index]));
              }
              return;
            }
          }
        }
        if (run.current !== mine) return;
        setStatus("stopped"); // nothing would play (offline, say)
        if (timed) recordTiming("preview-start", performance.now() - started, false, previewProvider(list.at(-1) ?? ""));
      } finally {
        if (run.current === mine) starting.current = false;
      }
    },
    [],
  );

  const start = useCallback(
    (list: string[], { tapped = true }: { tapped?: boolean } = {}) => {
      run.current += 1;
      sources.current = list;
      worked.current = null;
      const audio = audioRef.current;
      if (!audio) return;
      audio.pause();
      if (list.length === 0) {
        starting.current = false;
        audio.removeAttribute("src");
        audio.load();
        setStatus("stopped");
        return;
      }
      pauseOthers(audio);
      // From the start, even when it's the same song as the last answer.
      audio.currentTime = 0;
      audio.muted = mutedNow.current ?? readMuted(storage());
      setStatus("loading");
      void tryFrom(audio, list, 0, run.current, false, tapped);
    },
    [audioRef, tryFrom],
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    const list = sources.current;
    if (list.length === 0) return;
    const fresh = isFreshPlay(audio);
    if (audio.ended) audio.currentTime = 0;
    run.current += 1;
    pauseOthers(audio);
    setStatus("loading");
    void tryFrom(audio, list, worked.current ?? 0, run.current, fresh, true);
  }, [audioRef, tryFrom]);

  const stop = useCallback(() => {
    run.current += 1;
    starting.current = false;
    sources.current = [];
    worked.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setStatus("stopped");
  }, [audioRef]);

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
      const update = () => listener(audio.duration ? audio.currentTime / audio.duration : 0);
      for (const type of PROGRESS_EVENTS) audio.addEventListener(type, update);
      update();
      return () => {
        for (const type of PROGRESS_EVENTS) audio.removeEventListener(type, update);
      };
    },
    [audioRef],
  );

  // Following the element, and silence when the pop-out goes away.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const listeners = {
      playing: () => {
        starting.current = false;
        setStatus("playing");
      },
      waiting: () => setStatus("loading"),
      pause: () => {
        if (!starting.current) setStatus("stopped");
      },
      ended: () => setStatus("stopped"),
    };
    for (const [type, listener] of Object.entries(listeners)) audio.addEventListener(type, listener);
    return () => {
      for (const [type, listener] of Object.entries(listeners)) audio.removeEventListener(type, listener);
      audio.pause();
    };
  }, [audioRef]);

  return { status, muted, start, toggle, stop, setMuted, watchProgress };
}

// Only one preview plays at a time: Home's own preview, say, stops.
function pauseOthers(audio: HTMLAudioElement) {
  for (const other of document.querySelectorAll("audio")) {
    if (other !== audio && !other.paused) other.pause();
  }
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
