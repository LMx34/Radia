"use client";

import { useEffect, useState } from "react";
import { PlaySymbol, playLabel, ProgressRing } from "@/features/previews/play-symbol";
import type { StoryAudio } from "./story-audio";

// The buttons over a story's cover: the arrows either side, play and mute.
// All of them are faint and see-through, so the cover shows.
// (FAINT_LOOK without the hover, for a button that does nothing.)
const FAINT_LOOK =
  "bg-black/25 text-white/85 ring-1 ring-white/35 backdrop-blur-[2px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac";
const FAINT = `${FAINT_LOOK} hover:bg-black/35`;

// A faint arrow at one side of the cover (Lewis, 15 December 2026: a friend
// couldn't tell how to move between answers), in the play button's
// see-through style: a 44px target round a 34px circle. "Previous answer" is
// dimmed and does nothing on the first answer (going back from it stays
// there, and it doesn't react to a press): aria-disabled rather than
// disabled, so it keeps the keyboard's focus when going back lands there. On
// the last answer the right one goes back to everyone's answers, as tapping
// the right side does.
export function StoryArrow({
  side,
  inactive = false,
  last = false,
  onStep,
}: {
  side: "back" | "next";
  inactive?: boolean;
  last?: boolean;
  onStep: () => void;
}) {
  const label = side === "back" ? "Previous answer" : last ? "Back to everyone’s answers" : "Next answer";
  return (
    <button
      type="button"
      onClick={onStep}
      aria-disabled={inactive || undefined}
      aria-label={label}
      className={`group/arrow absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full focus-visible:outline-none aria-disabled:opacity-35 ${side === "back" ? "-left-3.5" : "-right-3.5"}`}
    >
      <span
        className={`grid size-[34px] place-items-center rounded-full group-focus-visible/arrow:outline-2 group-focus-visible/arrow:outline-offset-2 group-focus-visible/arrow:outline-lilac ${inactive ? FAINT_LOOK : `group-active/arrow:scale-90 ${FAINT}`}`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={side === "back" ? "M15 18l-6-6 6-6" : "M9 6l6 6-6 6"} />
        </svg>
      </span>
    </button>
  );
}

// The faint play button over the middle of the sleeve: pause and play the
// preview that started by itself. A ring inside its edge fills up as it
// plays, as on the Sunday reveal's button.
export function SleevePlay({ audio, song }: { audio: StoryAudio; song: string }) {
  const [progress, setProgress] = useState(0);
  const { watchProgress } = audio;
  useEffect(() => watchProgress(setProgress), [watchProgress]);

  return (
    <button
      type="button"
      onClick={audio.toggle}
      aria-label={playLabel(audio.status, song)}
      className={`relative grid size-16 place-items-center rounded-full active:scale-95 ${FAINT}`}
    >
      <ProgressRing progress={progress} width={5} />
      <PlaySymbol status={audio.status} className="size-7" />
    </button>
  );
}

// The small mute switch: a 44px target round a 32px faint circle, in the
// same see-through style as the play button. Remembered on this device.
export function MuteButton({
  muted,
  onMuted,
  className = "",
}: {
  muted: boolean;
  onMuted: (muted: boolean) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onMuted(!muted)}
      aria-label={muted ? "Unmute previews" : "Mute previews"}
      className={`group/mute grid size-11 place-items-center rounded-full focus-visible:outline-none ${className}`}
    >
      <span
        className={`grid size-8 place-items-center rounded-full group-active/mute:scale-90 group-focus-visible/mute:outline-2 group-focus-visible/mute:outline-offset-2 group-focus-visible/mute:outline-lilac ${FAINT}`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" />
          {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
        </svg>
      </span>
    </button>
  );
}
