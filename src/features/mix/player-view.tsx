"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { REVEAL_SCHEDULE } from "@/config";
import { SpotifyPill } from "@/features/posts/spotify-pill";
import { describeAgo } from "@/features/reveal/weekly-time";
import { MixCommentBox, MixCommentList, useMixComments } from "./comments-view";
import { PlainDisc } from "./disc";
import type { AnswerDetails, RackComment } from "./load-rack";
import { stepFrom, tapSide } from "./player";
import type { RackAnswer } from "./rack";

// The stories: one answer at a time, tapped through. Tapping the right half
// of the story goes on, the left half goes back, and after the last answer
// it returns to the rack. Under the story are its comments, on the same
// screen (scroll down for more), with the comment box pinned at the bottom.
// The preview plays only when its button (over the middle of the sleeve) is
// tapped.

const NO_DETAILS: AnswerDetails = { caption: null, previewSources: [], spotifyUrl: "" };

// The prompt on its strip of masking tape: torn at both ends.
const TORN = [
  "1.5% 0", "35% 2%", "70% 0", "98.5% 2%",
  "100% 30%", "98.6% 55%", "100% 80%", "98.8% 100%",
  "65% 98%", "30% 100%", "1.2% 98%",
  "0 72%", "1.6% 45%", "0 20%",
].join(", ");

export function PlayerView({
  queue,
  index,
  details,
  comments,
  you,
  prompt,
  now,
  onIndex,
  onRack,
  onShown,
}: {
  queue: RackAnswer[]; // as the rack showed them when the stories opened
  index: number;
  details: Record<string, AnswerDetails>;
  comments: RackComment[]; // every answer's, oldest first
  you: { id: string; name: string; photo: string | null };
  prompt: string;
  now: number;
  onIndex: (index: number) => void;
  onRack: () => void;
  onShown: (answer: RackAnswer) => void; // it's on screen: count it as viewed
}) {
  const answer = queue[index];
  const scroller = useRef<HTMLDivElement>(null);
  const { shown, post } = useMixComments(comments, you);
  const theirs = answer ? shown.filter((comment) => comment.answerId === answer.id) : [];
  const last = theirs.at(-1);

  function step(side: "back" | "next") {
    const next = stepFrom(index, queue.length, side);
    if (next === "rack") onRack();
    else onIndex(next);
  }

  // The latest callbacks, for the effects below.
  const latest = useRef({ step, onShown });
  useEffect(() => {
    latest.current = { step, onShown };
  });

  // Every cover in the queue, fetched now, so moving on never waits for one.
  useEffect(() => {
    for (const item of queue) {
      if (!item.albumArt) continue;
      const image = new window.Image();
      image.src = item.albumArt;
    }
  }, [queue]);

  // The CD slides out from behind the sleeve once, as the stories open.
  const [slid, setSlid] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSlid(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // A new answer on screen: it counts as viewed, and the story is back at
  // the top.
  useEffect(() => {
    if (!answer) return;
    latest.current.onShown(answer);
    scroller.current?.scrollTo({ top: 0 });
  }, [answer]);

  // After you post, show your comment at the end.
  useEffect(() => {
    if (!last?.pending) return;
    const box = scroller.current;
    if (!box) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: box.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [last?.id, last?.pending]);

  // Desktop: the arrow keys move between answers (not while typing).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") latest.current.step("next");
      else if (event.key === "ArrowLeft") latest.current.step("back");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!answer) return null;
  const detail = details[answer.id] ?? NO_DETAILS;
  const spotify = detail.spotifyUrl || `https://open.spotify.com/track/${answer.trackId}`;
  const ago = describeAgo(answer.createdAt, Math.max(now, answer.createdAt), REVEAL_SCHEDULE.timeZone);
  const song = `${answer.title} by ${answer.artist}`;

  // Taps on the story move between answers; taps on its buttons and links,
  // and anywhere in the comments, don't.
  function tap(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a")) return;
    const box = event.currentTarget.getBoundingClientRect();
    step(tapSide(event.clientX, box.left, box.width));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} data-pull-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          data-part="player"
          onClick={tap}
          className="flex flex-col gap-2.5 px-4 pt-1 pb-4 select-none"
          style={{ ["--art" as string]: "min(260px, 33dvh)" }}
        >
          <div role="group" aria-label={`Answer ${index + 1} of ${queue.length}`} className="flex gap-1">
            {queue.map((item, slot) => (
              <span
                key={`${item.id}-${slot}`}
                className={`h-1 flex-1 rounded-full ${slot === index ? "bg-text" : slot < index ? "bg-text/50" : "bg-line-strong"}`}
              />
            ))}
          </div>

          <div className="flex min-h-11 items-center gap-3">
            <Avatar name={answer.name} photo={answer.photo} size="md" own={answer.mine} />
            <p className="min-w-0 flex-1 truncate text-sm">
              <span className="font-semibold">{answer.mine ? "You" : answer.name}</span>
              <span className="text-text-muted">{` · ${ago}`}</span>
            </p>
          </div>

          {/* This week's prompt, on masking tape like the Home CD's label. */}
          <p
            className="w-fit max-w-full -rotate-1 truncate bg-tape px-3.5 py-1.5 text-[15px] leading-tight font-semibold text-tape-ink shadow-sm shadow-black/40"
            style={{ clipPath: `polygon(${TORN})` }}
          >
            <span className="sr-only">This week’s prompt: </span>
            {prompt}
          </p>

          <div className="grid place-items-center py-1">
            <div className="relative" style={{ width: "calc(var(--art) * 1.25)", height: "var(--art)" }}>
              <span
                className="absolute top-[2%] left-0 block transition-transform duration-500 ease-out motion-reduce:transition-none"
                style={{ width: "calc(var(--art) * 0.96)", transform: slid ? "translateX(30%)" : "translateX(0)" }}
              >
                <PlainDisc className="w-full" />
              </span>
              <span
                className="absolute top-0 left-0 block overflow-hidden rounded-[18px] bg-surface-raised shadow-xl shadow-black/50"
                style={{ width: "var(--art)", height: "var(--art)" }}
              >
                {answer.albumArt && (
                  <Image
                    src={answer.albumArt}
                    alt={`Album cover for ${answer.title}`}
                    fill
                    sizes="280px"
                    unoptimized
                    loading="eager"
                    className="object-cover"
                  />
                )}
                <span className="absolute inset-0 grid place-items-center">
                  <SleevePlay key={answer.id} sources={detail.previewSources} song={song} />
                </span>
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
            <SpotifyPill href={spotify} song={song} />
          </div>

          {detail.caption && <p className="text-sm break-words text-text-2">{`“${detail.caption}”`}</p>}
          {detail.previewSources.length === 0 && <p className="text-xs text-text-muted">No preview for this one</p>}
        </div>

        <MixCommentList comments={theirs} now={now} />
      </div>

      <MixCommentBox onPost={(text, onFail) => post(answer.id, text, onFail)} />
    </div>
  );
}

// A faint, see-through play button over the middle of the sleeve: tap to
// play the 30-second preview, tap again to pause. If one source won't play,
// the next is tried. It stops when you move to another answer or leave the
// stories, and starting it stops any other preview playing on the page.
function SleevePlay({ sources, song }: { sources: string[]; song: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [status, setStatus] = useState<"stopped" | "loading" | "playing">("stopped");
  const [failed, setFailed] = useState(false);
  const sourceIndex = useRef(0);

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
    for (const other of document.querySelectorAll("audio")) {
      if (other !== audio && !other.paused) other.pause();
    }
    if (audio.ended) audio.currentTime = 0;
    setStatus("loading");
    for (let index = sourceIndex.current; index < sources.length; index += 1) {
      if (audio.getAttribute("src") !== sources[index]) audio.src = sources[index];
      try {
        await audio.play();
        sourceIndex.current = index;
        return;
      } catch (error) {
        // Paused before it started, or the browser refused: stop here.
        // Anything else means this source can't be played: try the next.
        if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) {
          setStatus("stopped");
          return;
        }
      }
    }
    setStatus("stopped");
    setFailed(true);
  }

  if (sources.length === 0 || failed) return null;
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-label={status === "stopped" ? `Play a 30-second preview of ${song}` : `Pause the preview of ${song}`}
        className="grid size-16 place-items-center rounded-full bg-black/25 text-white/85 ring-1 ring-white/35 backdrop-blur-[2px] transition hover:bg-black/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac active:scale-95"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7" fill="currentColor">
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
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => setStatus("playing")}
        onWaiting={() => setStatus("loading")}
        onPause={() => setStatus("stopped")}
        onEnded={() => setStatus("stopped")}
      />
    </>
  );
}
