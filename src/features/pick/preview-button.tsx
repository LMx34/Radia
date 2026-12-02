"use client";

import { useEffect, useRef, useState } from "react";

// Only one preview plays at a time: starting one stops the others.
let playingNow: HTMLAudioElement | null = null;

const SIZES = {
  lg: { button: "size-14", icon: "size-6" }, // on an album cover
  sm: { button: "size-11", icon: "size-5" }, // beside a song, e.g. on Home
};

// A round play/pause button for a song's 30-second preview (from Apple).
// A ring around it fills up as the preview plays. Nothing downloads until
// someone taps it.
export function PreviewButton({
  src,
  song,
  size = "lg",
  className = "",
}: {
  src: string;
  song: string; // e.g. "Wonderwall by Oasis", for screen readers
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [status, setStatus] = useState<"stopped" | "loading" | "playing">("stopped");
  const [progress, setProgress] = useState(0); // 0 to 1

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
    if (audio.ended) audio.currentTime = 0;
    setStatus("loading");
    try {
      await audio.play();
    } catch {
      setStatus("stopped"); // couldn't play (offline, say)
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
        src={src}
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
        className={`relative grid place-items-center rounded-full bg-night/75 text-white shadow-lg shadow-black/40 backdrop-blur-sm transition hover:bg-night/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${button}`}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
          <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="var(--color-lilac)"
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
