"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isFreshPlay, recordPlayback } from "@/features/analytics/playbacks";
import { readMuted, writeMuted } from "./mute";

// The stories' sound, as on Instagram: each answer's preview starts by
// itself, and muting (remembered on this device) keeps it going silently.
//
// One <audio> serves every answer (the panel draws it, and hands its ref in
// here), so the preview can be started straight from the tap that opens the
// stories or moves to the next answer: phones only let sound start from a
// tap, and only on an element that has started from one. If the phone still
// refuses, the preview waits for a tap on the play button.

export type StoryStatus = "stopped" | "loading" | "playing";

export type StoryAudio = {
  status: StoryStatus;
  muted: boolean;
  // Plays these sources from the start (the first that works), stopping
  // whatever was playing. An empty list just stops.
  start: (sources: string[]) => void;
  // Pauses, or carries on (from the start once it's finished).
  toggle: () => void;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  // Calls `listener` with how far through the preview is (0 to 1) whenever
  // that changes; returns the function that stops listening.
  watchProgress: (listener: (progress: number) => void) => () => void;
  // For the <audio> element.
  events: {
    onPlaying: () => void;
    onWaiting: () => void;
    onPause: () => void;
    onEnded: () => void;
  };
};

const PROGRESS_EVENTS = ["timeupdate", "loadstart", "emptied", "ended"] as const;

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

  const tryFrom = useCallback(async (audio: HTMLAudioElement, list: string[], from: number, mine: number) => {
    starting.current = true;
    try {
      for (let index = from; index < list.length; index += 1) {
        if (run.current !== mine) return;
        if (audio.getAttribute("src") !== list[index]) audio.src = list[index];
        try {
          await audio.play();
          return;
        } catch (error) {
          if (run.current !== mine) return;
          // Paused before it started, or the phone won't play it without a
          // tap: wait for the play button. Anything else means this source
          // can't be played: try the next.
          if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) {
            setStatus("stopped");
            return;
          }
        }
      }
      if (run.current === mine) setStatus("stopped"); // nothing would play (offline, say)
    } finally {
      if (run.current === mine) starting.current = false;
    }
  }, []);

  const start = useCallback(
    (list: string[]) => {
      run.current += 1;
      sources.current = list;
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
      void tryFrom(audio, list, 0, run.current);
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
    // A tap that plays it from the start counts as a playback (for the admin
    // centre), as with every other preview; starting by itself doesn't.
    if (isFreshPlay(audio)) recordPlayback();
    if (audio.ended) audio.currentTime = 0;
    run.current += 1;
    pauseOthers(audio);
    setStatus("loading");
    const current = list.indexOf(audio.getAttribute("src") ?? "");
    void tryFrom(audio, list, Math.max(current, 0), run.current);
  }, [audioRef, tryFrom]);

  const stop = useCallback(() => {
    run.current += 1;
    starting.current = false;
    sources.current = [];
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

  // Silence when the pop-out goes away.
  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, [audioRef]);

  return {
    status,
    muted,
    start,
    toggle,
    stop,
    setMuted,
    watchProgress,
    events: {
      onPlaying: () => {
        starting.current = false;
        setStatus("playing");
      },
      onWaiting: () => setStatus("loading"),
      onPause: () => {
        if (!starting.current) setStatus("stopped");
      },
      onEnded: () => setStatus("stopped"),
    },
  };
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
