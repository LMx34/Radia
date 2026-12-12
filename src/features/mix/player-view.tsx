"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Avatar } from "@/components/avatar";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { REVEAL_SCHEDULE } from "@/config";
import { SpotifyPill } from "@/features/posts/spotify-pill";
import { describeAgo } from "@/features/reveal/weekly-time";
import { Disc } from "./disc";
import type { AnswerDetails } from "./load-rack";
import { readMuted, writeMuted } from "./mute";
import { stepFrom, tapSide } from "./player";
import type { RackAnswer } from "./rack";

// The player: one answer at a time, tapped through like stories. The right
// half of the screen goes on, the left half goes back, and after the last
// answer it returns to the rack. The 30-second preview starts by itself
// (the tap that got here counts as the go-ahead for sound).

const NO_DETAILS: AnswerDetails = { caption: null, previewSources: [], spotifyUrl: "" };

export function PlayerView({
  queue,
  index,
  details,
  commentCount,
  prompt,
  now,
  onIndex,
  onRack,
  onComments,
  onShown,
}: {
  queue: RackAnswer[]; // as the rack showed them when the player opened
  index: number;
  details: Record<string, AnswerDetails>;
  commentCount: (answerId: string) => number;
  prompt: string;
  now: number;
  onIndex: (index: number) => void;
  onRack: () => void;
  onComments: () => void;
  onShown: (answer: RackAnswer) => void; // it's on screen: count it as viewed
}) {
  // Muted or not, remembered on this device for every answer.
  const [muted, setMuted] = useState(() => readMuted(storage()));
  const answer = queue[index];
  if (!answer) return null;

  function step(side: "back" | "next") {
    const next = stepFrom(index, queue.length, side);
    if (next === "rack") onRack();
    else onIndex(next);
  }

  return (
    <Stage
      key={`${answer.id}-${index}`}
      answer={answer}
      detail={details[answer.id] ?? NO_DETAILS}
      position={{ index, total: queue.length }}
      comments={commentCount(answer.id)}
      prompt={prompt}
      now={now}
      muted={muted}
      onMuted={(value) => {
        setMuted(value);
        writeMuted(storage(), value);
      }}
      onStep={step}
      onRack={onRack}
      onComments={onComments}
      onShown={onShown}
    />
  );
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function Stage({
  answer,
  detail,
  position,
  comments,
  prompt,
  now,
  muted,
  onMuted,
  onStep,
  onRack,
  onComments,
  onShown,
}: {
  answer: RackAnswer;
  detail: AnswerDetails;
  position: { index: number; total: number };
  comments: number;
  prompt: string;
  now: number;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onStep: (side: "back" | "next") => void;
  onRack: () => void;
  onComments: () => void;
  onShown: (answer: RackAnswer) => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const preview = usePreview(audioRef, detail.previewSources, muted);
  // The rim as it was in the rack (it turns silver once it's been shown).
  const rim = answer.mine ? "mine" : answer.viewed ? "viewed" : "new";
  const spotify = detail.spotifyUrl || `https://open.spotify.com/track/${answer.trackId}`;

  // Shown now: it counts as viewed.
  const shown = useRef(onShown);
  useEffect(() => {
    shown.current(answer);
  }, [answer]);

  // The CD slides out from behind the art a moment after it appears.
  const [slid, setSlid] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSlid(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Desktop: arrows move between answers, the space bar plays or pauses.
  const toggle = useRef(preview.toggle);
  useEffect(() => {
    toggle.current = preview.toggle;
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") onStep("next");
      else if (event.key === "ArrowLeft") onStep("back");
      else if (event.key === " " && !target?.closest("button, a")) {
        event.preventDefault();
        toggle.current();
      } else return;
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStep]);

  function tap(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a")) return;
    const box = event.currentTarget.getBoundingClientRect();
    onStep(tapSide(event.clientX, box.left, box.width));
  }

  const ago = describeAgo(answer.createdAt, Math.max(now, answer.createdAt), REVEAL_SCHEDULE.timeZone);

  return (
    <div
      data-part="player"
      onClick={tap}
      className="flex min-h-0 flex-1 flex-col gap-2.5 px-4 pt-1 pb-3 select-none"
      style={{ ["--art" as string]: "min(260px, 33dvh)" }}
    >
      <div role="group" aria-label={`Answer ${position.index + 1} of ${position.total}`} className="flex gap-1">
        {Array.from({ length: position.total }, (_, slot) => (
          <span
            key={slot}
            className={`h-1 flex-1 rounded-full ${slot === position.index ? "bg-text" : slot < position.index ? "bg-text/50" : "bg-line-strong"}`}
          />
        ))}
      </div>

      <div className="flex items-center gap-3">
        <Avatar name={answer.name} photo={answer.photo} size="md" own={answer.mine} />
        <p className="min-w-0 flex-1 truncate text-sm">
          <span className="font-semibold">{answer.mine ? "You" : answer.name}</span>
          <span className="text-text-muted">{` · ${ago}`}</span>
        </p>
        <button
          type="button"
          onClick={onRack}
          aria-label="Back to the rack"
          className="grid size-11 shrink-0 place-items-center rounded-full text-text transition hover:bg-surface-raised active:scale-90"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <p className="w-fit max-w-full truncate rounded-full bg-surface-raised px-3 py-1 text-xs text-text-2">{prompt}</p>

      <div className="grid min-h-0 flex-1 place-items-center">
        <div className="relative" style={{ width: "calc(var(--art) * 1.25)", height: "var(--art)" }}>
          <span
            className="absolute top-[2%] left-0 block transition-transform duration-500 ease-out motion-reduce:transition-none"
            style={{ width: "calc(var(--art) * 0.96)", transform: slid ? "translateX(30%)" : "translateX(0)" }}
          >
            <Disc art={answer.albumArt} rim={rim} className="w-full" />
          </span>
          <span className="absolute top-0 left-0 block overflow-hidden rounded-[18px] bg-surface-raised shadow-xl shadow-black/50" style={{ width: "var(--art)", height: "var(--art)" }}>
            {answer.albumArt && (
              <Image src={answer.albumArt} alt={`Album cover for ${answer.title}`} fill sizes="280px" unoptimized className="object-cover" />
            )}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5 text-lg leading-tight font-semibold">
            <span className="truncate">{answer.title}</span>
            {answer.explicit && <ExplicitBadge />}
          </p>
          <p className="truncate text-sm text-text-muted">{answer.artist}</p>
        </div>
        <SpotifyPill href={spotify} song={`${answer.title} by ${answer.artist}`} />
      </div>

      {detail.caption && <p className="text-sm break-words text-text-2">{`“${detail.caption}”`}</p>}

      <Controls preview={preview} muted={muted} onMuted={onMuted} />

      <button type="button" onClick={onComments} className={`w-full ${SECONDARY_BUTTON}`}>
        {comments > 0 ? `Comments · ${comments}` : "Comments"}
      </button>

      <audio
        ref={audioRef}
        preload="auto"
        onPlaying={preview.onPlaying}
        onWaiting={preview.onWaiting}
        onPause={preview.onPause}
        onEnded={preview.onEnded}
        onTimeUpdate={preview.onTimeUpdate}
      />
    </div>
  );
}

function Controls({
  preview,
  muted,
  onMuted,
}: {
  preview: ReturnType<typeof usePreview>;
  muted: boolean;
  onMuted: (muted: boolean) => void;
}) {
  if (!preview.available) {
    return <p className="py-2.5 text-center text-sm text-text-muted">No preview for this one</p>;
  }
  const playing = preview.status === "playing" || preview.status === "loading";
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={preview.toggle}
        aria-label={playing ? "Pause the preview" : "Play the preview"}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-lilac text-on-lilac transition hover:bg-lilac-hover active:scale-95"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="currentColor">
          {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />}
        </svg>
      </button>
      <div
        role="progressbar"
        aria-label="Preview progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(preview.progress * 100)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-strong"
      >
        <div className="h-full rounded-full bg-lilac" style={{ width: `${preview.progress * 100}%` }} />
      </div>
      <button
        type="button"
        onClick={() => onMuted(!muted)}
        aria-label={muted ? "Unmute previews" : "Mute previews"}
        aria-pressed={muted}
        className="grid size-11 shrink-0 place-items-center rounded-full border border-line-strong text-text transition hover:bg-surface-raised active:scale-95"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" />
          {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
        </svg>
      </button>
    </div>
  );
}

// The preview for this answer: starts by itself, tries the next source if
// one won't play, and stops when the answer goes away. A browser that won't
// start it without a tap leaves it paused, ready for the play button.
function usePreview(audioRef: RefObject<HTMLAudioElement | null>, sources: string[], muted: boolean) {
  const [status, setStatus] = useState<"loading" | "playing" | "paused" | "failed">("loading");
  const [progress, setProgress] = useState(0);
  const mutedNow = useRef(muted);
  useEffect(() => {
    mutedNow.current = muted;
  });
  const key = sources.join(" ");
  const available = sources.length > 0 && status !== "failed";

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || key === "") return;
    const list = key.split(" ");
    let cancelled = false;
    audio.muted = mutedNow.current;
    void (async () => {
      for (const source of list) {
        if (cancelled) return;
        audio.src = source;
        try {
          await audio.play();
          return;
        } catch (error) {
          if (cancelled) return;
          // The browser wants a tap first (or it was stopped as it began).
          if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")) {
            setStatus("paused");
            return;
          }
        }
      }
      if (!cancelled) setStatus("failed");
    })();
    return () => {
      cancelled = true;
      audio.pause();
    };
  }, [audioRef, key]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [audioRef, muted]);

  function toggle() {
    const audio = audioRef.current;
    if (!audio || !audio.getAttribute("src")) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (audio.ended) audio.currentTime = 0;
    setStatus("loading");
    audio.play().catch(() => setStatus("paused"));
  }

  return {
    available,
    status,
    progress,
    toggle,
    onPlaying: () => setStatus("playing"),
    onWaiting: () => setStatus("loading"),
    onPause: () => setStatus("paused"),
    onEnded: () => {
      setStatus("paused");
      setProgress(0);
    },
    onTimeUpdate: () => {
      const audio = audioRef.current;
      setProgress(audio && audio.duration ? audio.currentTime / audio.duration : 0);
    },
  };
}
