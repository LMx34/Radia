"use client";

import { useEffect, useRef, useState } from "react";
import { isFreshPlay, recordPlayback } from "@/features/analytics/playbacks";
import { recordTiming } from "@/features/analytics/timing-queue";

// Only one preview plays at a time: starting one stops the others.
let playingNow: HTMLAudioElement | null = null;

const SIZES = {
  lg: { button: "size-13", icon: "size-6" }, // on an album cover
  sm: { button: "size-11", icon: "size-5" }, // beside a song, e.g. on Home
};

// A round lilac play/pause button for a song's 30-second preview. A dark ring
// inside its edge fills up as the preview plays. Nothing downloads until someone taps it.
//
// `sources` are the addresses to try, in order (Apple's preview, then Deezer's
// through /api/previews/deezer/…; see previewSourcesForPick). If one won't
// play (it's gone, or Deezer has no preview any more), the next is tried.
export function PreviewButton({
  sources,
  song,
  size = "lg",
  className = "",
  pickId,
}: {
  sources: string[];
  // The post's pick, so a fresh play also counts as a listen of it (its
  // listen count). Home's own upcoming pick has none.
  pickId?: string;
  song: string; // e.g. "Wonderwall by Oasis", for screen readers
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [status, setStatus] = useState<"stopped" | "loading" | "playing">("stopped");
  const [progress, setProgress] = useState(0); // 0 to 1
  // The source that last worked (or is to be tried first).
  const sourceIndex = useRef(0);
  // Whether this run-through has already counted as a playback, so pausing
  // in the first instant (still at 0s) and playing again doesn't count twice.
  const counted = useRef(false);
  const sourcesKey = sources.join(" ");

  // New sources (the page refreshed with a different song): start again from
  // the first.
  useEffect(() => {
    sourceIndex.current = 0;
    counted.current = false;
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
    audio?.removeAttribute("src");
  }, [sourcesKey]);

  // Stop when this leaves the screen, such as when you go to another page
  // (Radia keeps recent pages ready in the background, so it wouldn't stop
  // by itself).
  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (playingNow && playingNow !== audio) playingNow.pause();
    playingNow = audio;
    // For the admin centre (and a post's listen count): a play from the
    // start counts once, whichever source ends up playing; resuming
    // part-way through doesn't.
    const fresh = audio.ended || (isFreshPlay(audio) && !counted.current);
    if (audio.ended) audio.currentTime = 0;
    setStatus("loading");

    // For the admin centre: how long from the tap until sound starts, when
    // it has to load (resuming a loaded preview is instant, so isn't timed).
    const started = performance.now();
    const timed = audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;

    // Try each source in turn, starting with the one that last worked.
    for (let index = sourceIndex.current; index < sources.length; index += 1) {
      if (audio.getAttribute("src") !== sources[index]) audio.src = sources[index];
      try {
        await audio.play();
        sourceIndex.current = index;
        if (fresh) {
          counted.current = true;
          recordPlayback(pickId);
        }
        if (timed) recordTiming("preview-start", performance.now() - started, true, previewProvider(sources[index]));
        return;
      } catch (error) {
        // Paused before it started (nothing to record: they changed their
        // mind), or the browser won't allow playing (it never played): stop
        // here. Anything else means this source can't be played.
        if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) {
          setStatus("stopped");
          if (timed && error.name === "NotAllowedError") {
            recordTiming("preview-start", performance.now() - started, false, previewProvider(sources[index]));
          }
          return;
        }
      }
    }
    setStatus("stopped"); // nothing would play (offline, say)
    if (timed) {
      recordTiming("preview-start", performance.now() - started, false, previewProvider(sources[sources.length - 1] ?? ""));
    }
  }

  const { button, icon } = SIZES[size];
  const circumference = 2 * Math.PI * 46;
  const playing = status !== "stopped";

  // The outer box takes `className` (e.g. to sit in a cover's corner); the
  // button inside stays "relative" so its progress ring lines up.
  return (
    <span className={`inline-flex shrink-0 ${className}`}>
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => setStatus("playing")}
        onWaiting={() => setStatus("loading")}
        onPause={() => setStatus("stopped")}
        onEnded={() => {
          setStatus("stopped");
          setProgress(0);
        }}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setProgress(audio.duration ? audio.currentTime / audio.duration : 0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? `Pause the preview of ${song}` : `Play a 30-second preview of ${song}`}
        className={`relative grid place-items-center rounded-full bg-lilac text-on-lilac shadow-lg shadow-black/40 transition hover:bg-lilac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${button}`}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
          <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="currentColor"
            strokeOpacity={progress > 0 ? 0.7 : 0}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={icon} fill="currentColor">
          {status === "playing" ? (
            <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
          ) : status === "loading" ? (
            <path
              d="M12 3a9 9 0 1 0 9 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="origin-center motion-safe:animate-spin"
            />
          ) : (
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
          )}
        </svg>
      </button>
    </span>
  );
}

// Which service a preview address belongs to, for its timing.
export function previewProvider(source: string): string {
  return source.startsWith("/api/previews/deezer/") || source.endsWith("?from=deezer") ? "deezer" : "itunes";
}

// The addresses to try for a search result's preview, before it's picked
// (/api/previews/song/[id] looks its previews up): Apple's, then Deezer's,
// as previewSourcesForPick gives for a saved pick.
export function songPreviewSources(spotifyId: string): string[] {
  const base = `/api/previews/song/${encodeURIComponent(spotifyId)}`;
  return [`${base}?from=itunes`, `${base}?from=deezer`];
}
