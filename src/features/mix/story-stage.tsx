"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { RecordDisc } from "./disc";
import type { RackAnswer } from "./rack";
import type { StoryAudio } from "./story-audio";
import { MuteButton, SleevePlay, StoryArrow } from "./story-controls";
import { ART_FLOOR, ART_LIMIT, STORY } from "./story-sizes";

// The middle of a story: the cover, with its record peeking out, its play
// and mute buttons, an arrow either side, and clear space above and below.
export function StoryStage({
  answer,
  song,
  hasPreview,
  audio,
  first,
  last,
  onArrow,
}: {
  answer: RackAnswer;
  song: string; // "Title by Artist", for the play button's label
  hasPreview: boolean;
  audio: StoryAudio;
  first: boolean;
  last: boolean;
  onArrow: (side: "back" | "next") => void;
}) {
  // The record slides out from behind the sleeve once, as the stories open.
  const [slid, setSlid] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSlid(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <Gap />
      {/* The cover's row: its height is the cover's size (size-[100cqh]). */}
      <div
        data-part="stage"
        className="relative [container-type:size]"
        style={{ flex: "1 0 0px", minHeight: ART_FLOOR, maxHeight: ART_LIMIT }}
      >
        <StoryArrow side="back" inactive={first} onStep={() => onArrow("back")} />
        <div className="absolute top-0 left-1/2 size-[100cqh] -translate-x-1/2">
          {/* The record, peeking out to the right of its sleeve. */}
          <span
            className="absolute top-[2%] left-0 block w-[96%] transition-transform duration-500 ease-out motion-reduce:transition-none"
            style={{ transform: slid ? "translateX(19%)" : "translateX(0)" }}
          >
            <RecordDisc className="w-full" />
          </span>
          <span className="absolute inset-0 block overflow-hidden rounded-[18px] bg-mix-card shadow-xl shadow-black/50">
            {answer.albumArt && (
              <Image
                src={answer.albumArt}
                alt={`Album cover for ${answer.title}`}
                fill
                sizes={`${STORY.artMax}px`}
                unoptimized
                loading="eager"
                className="object-cover"
              />
            )}
            {hasPreview ? (
              <>
                <span className="absolute inset-0 grid place-items-center">
                  <SleevePlay audio={audio} song={song} />
                </span>
                {/* Mute, small, in the sleeve's corner. */}
                <MuteButton muted={audio.muted} onMuted={audio.setMuted} className="absolute top-1 right-1" />
              </>
            ) : (
              // Where the play button would be, so it takes no room in
              // the story (which mustn't scroll without comments).
              <span className="absolute inset-0 grid place-items-center p-3">
                <span className="rounded-[14px] bg-black/70 px-3 py-1.5 text-center text-xs font-medium text-balance text-text-2">
                  No preview for this one
                </span>
              </span>
            )}
          </span>
        </div>
        <StoryArrow side="next" last={last} onStep={() => onArrow("next")} />
      </div>
      <Gap />
    </>
  );
}

// The clear space above or below the cover: GAP_MIN to start with, then
// first to grow (its grow factor dwarfs the cover's), up to GAP.
function Gap() {
  return <span aria-hidden="true" className="block" style={{ flex: `1000 0 ${STORY.gapMin}px`, maxHeight: STORY.gap }} />;
}
