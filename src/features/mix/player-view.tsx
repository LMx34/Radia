"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { REVEAL_SCHEDULE } from "@/config";
import { recordMixListen } from "@/features/analytics/mix-events";
import { SpotifyPill } from "@/features/posts/spotify-pill";
import { describeAgo } from "@/features/reveal/weekly-time";
import type { Row } from "@/lib/db/types";
import {
  EMPTY_DRAFT,
  MixCommentBox,
  MixCommentList,
  useMixComments,
  type CommentDraft,
  type ShownComment,
} from "./comments-view";
import { RecordDisc } from "./disc";
import type { AnswerDetails, RackComment, RackLike } from "./load-rack";
import { MixLikes } from "./likes";
import { stepFrom, tapSide } from "./player";
import { PromptCard } from "./prompt-card";
import type { RackAnswer } from "./rack";
import type { StoryAudio } from "./story-audio";
import { ART_FLOOR, ART_LIMIT, STORY, STORY_HEIGHT, STORY_HEIGHT_WITH_COMMENTS } from "./story-sizes";

// The stories: one answer at a time, tapped through. Tapping the right half
// of the story goes on, the left half goes back, and after the last answer
// it returns to the rack. Faint arrows either side of the cover show this
// (and are how screen readers move between answers: each new answer is
// announced). They're beside the cover, and scroll with it.
//
// Each story is one layout (Lewis, 15 December 2026; sizes in
// story-sizes.ts): the prompt card, the progress bar, who answered, the
// cover with clear space above and below it, the song with Open in Spotify
// (and "N comments" under it when there are any, which scrolls down to
// them), the caption and a thin line. That part fills the screen between
// the top bar and the comment box (pinned at the bottom), so with no
// comments nothing scrolls; comments come after the line, and scrolling
// down shows them.
//
// Each answer's preview starts by itself (see story-audio.ts): the faint
// button over the middle of the sleeve pauses and plays it, and the small
// one in its corner mutes it. While you're typing a comment, a tap on the
// story only puts the keyboard away.

const NO_DETAILS: AnswerDetails = { caption: null, previewSources: [], spotifyUrl: "" };

// The play and mute buttons: faint and see-through, so the cover shows.
// (FAINT_LOOK without the hover, for a button that does nothing.)
const FAINT_LOOK =
  "bg-black/25 text-white/85 ring-1 ring-white/35 backdrop-blur-[2px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac";
const FAINT = `${FAINT_LOOK} hover:bg-black/35`;

// What the stories play for an answer.
export function sourcesFor(answer: RackAnswer | undefined, details: Record<string, AnswerDetails>): string[] {
  return answer ? (details[answer.id]?.previewSources ?? []) : [];
}

export function PlayerView({
  queue,
  index,
  details,
  comments,
  likes,
  you,
  prompt,
  now,
  audio,
  onIndex,
  onRack,
  onShown,
}: {
  queue: RackAnswer[]; // as the rack showed them when the stories opened
  index: number;
  details: Record<string, AnswerDetails>;
  comments: RackComment[]; // every answer's, oldest first
  likes: RackLike[]; // every answer's you may see, newest first
  you: { id: string; name: string; photo: string | null };
  prompt: Row<"mix_prompts">;
  now: number;
  audio: StoryAudio; // the stories' sound, started by whoever opens them
  onIndex: (index: number) => void;
  onRack: () => void;
  onShown: (answer: RackAnswer) => void; // it's on screen: count it as viewed
}) {
  const answer = queue[index];
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const commentsRef = useRef<HTMLElement>(null);
  const { shown, post } = useMixComments(comments, you);
  const theirs = answer ? shown.filter((comment) => comment.answerId === answer.id) : [];
  const last = theirs.at(-1);
  // Each answer's comment box keeps its own words, so a draft (or a comment
  // that couldn't be posted) stays with the answer it was written for.
  const [drafts, setDrafts] = useState<Record<string, CommentDraft>>({});
  // The comments whose replies are showing ("View N replies").
  const [openThreads, setOpenThreads] = useState<ReadonlySet<string>>(new Set());
  // Whether you were typing when the story was pressed (by the time the tap
  // arrives, the press has already taken the focus away).
  const typingAtPress = useRef(false);

  // Moving on starts the next preview from the tap itself (see
  // story-audio.ts). Going back to the rack takes the stories away, so if
  // the focus was in them (on the last arrow, say), it moves to the
  // pop-out's heading rather than off the page.
  function step(side: "back" | "next") {
    const next = stepFrom(index, queue.length, side);
    if (next === "rack") {
      if (root.current?.contains(document.activeElement)) {
        root.current.closest("[data-mix-popout]")?.querySelector<HTMLElement>("h2[tabindex]")?.focus();
      }
      onRack();
      return;
    }
    audio.start(sourcesFor(queue[next], details));
    onIndex(next);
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

  // The record slides out from behind the sleeve once, as the stories open.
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

  // An answer's preview that's playing (by itself or after a tap) counts as
  // heard, for the admin centre (the database keeps the first per answer).
  const playingId = answer && audio.status === "playing" ? answer.id : null;
  useEffect(() => {
    if (playingId) recordMixListen(playingId);
  }, [playingId]);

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

  // "N comments": down to the comments (only the story's own scrolling part
  // moves, never the page behind the pop-out), and the keyboard's focus
  // with them.
  function toComments() {
    const box = scroller.current;
    const list = commentsRef.current;
    if (!box || !list) return;
    const top = box.scrollTop + list.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
    list.focus({ preventScroll: true });
  }

  function changeDraft(id: string, change: (draft: CommentDraft) => CommentDraft) {
    setDrafts((all) => ({ ...all, [id]: change(all[id] ?? EMPTY_DRAFT) }));
  }

  function postComment(text: string) {
    const id = answer.id;
    const replyTo = drafts[id]?.replyTo ?? null;
    const gif = drafts[id]?.gif ?? null;
    changeDraft(id, () => EMPTY_DRAFT);
    // A reply opens its thread, so it shows straight away.
    if (replyTo) showThread(replyTo.parentId ?? replyTo.id);
    post(
      id,
      text,
      // Back to replying, with your words, your GIF and why.
      (error) =>
        changeDraft(id, (draft) => ({
          text: draft.text || text,
          error,
          replyTo: draft.replyTo ?? replyTo,
          gif: draft.gif ?? gif,
        })),
      replyTo,
      gif,
    );
  }

  function showThread(commentId: string) {
    setOpenThreads((current) => (current.has(commentId) ? current : new Set([...current, commentId])));
  }

  function toggleThread(commentId: string) {
    setOpenThreads((current) => {
      const next = new Set(current);
      if (!next.delete(commentId)) next.add(commentId);
      return next;
    });
  }

  // Reply mode for this answer's box, ready to write in.
  function replyTo(comment: ShownComment) {
    changeDraft(answer.id, (draft) => ({ ...draft, replyTo: comment }));
    if (typeof document !== "undefined") document.getElementById("mix-comment")?.focus();
  }

  // Taps on the story move between answers; taps on its buttons and links,
  // and anywhere in the comments, don't. While you're typing, a tap (the
  // arrows' too) only puts the keyboard away.
  function press() {
    typingAtPress.current = isTyping(document.activeElement);
  }
  function stopTyping() {
    const field = document.activeElement;
    if (isTyping(field)) (field as HTMLElement).blur();
  }
  // The arrows' own clicks arrive before the story's (below), which then
  // clears the press. "Previous answer" does nothing on the first answer.
  function arrow(side: "back" | "next") {
    if (typingAtPress.current) stopTyping();
    else if (side === "next" || index > 0) step(side);
  }
  function tap(event: MouseEvent<HTMLDivElement>) {
    const wasTyping = typingAtPress.current;
    typingAtPress.current = false;
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (wasTyping) {
      stopTyping();
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    step(tapSide(event.clientX, box.left, box.width));
  }

  const hasPreview = detail.previewSources.length > 0;
  const count = theirs.length;

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      {/* Each new answer, for screen readers. */}
      <p aria-live="polite" className="sr-only">
        {`${answer.mine ? "Your" : `${answer.name}’s`} answer, ${index + 1} of ${queue.length}`}
      </p>
      {/* Swiping down from its top closes the pop-out (popout.tsx), but not
          while this answer's comment box has words or a GIF in it, so an unposted
          comment isn't thrown away. */}
      <div
        ref={scroller}
        data-pull-scroll
        data-keep-open={drafts[answer.id]?.text.trim() || drafts[answer.id]?.gif ? "" : undefined}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
      >
        {/* The story, filling the screen down to the comment box. The cover
            and the space either side of it take what the rest leaves: the
            spaces grow first (up to GAP), then the cover (up to its limit),
            so on a short screen the cover gives way before the spaces do. */}
        <div
          data-part="player"
          onPointerDown={press}
          onClick={tap}
          className="flex flex-col px-4 pt-1 pb-4 select-none"
          style={{ minHeight: count > 0 ? STORY_HEIGHT_WITH_COMMENTS : STORY_HEIGHT }}
        >
          <PromptCard prompt={prompt} now={now} inStory />

          <div role="group" aria-label={`Answer ${index + 1} of ${queue.length}`} className="mt-3 flex shrink-0 gap-1">
            {queue.map((item, slot) => (
              <span
                key={`${item.id}-${slot}`}
                className={`h-1 flex-1 rounded-full ${slot === index ? "bg-text" : slot < index ? "bg-text/50" : "bg-line-strong"}`}
              />
            ))}
          </div>

          <div className="mt-3 flex min-h-11 shrink-0 items-center gap-3">
            <Avatar name={answer.name} photo={answer.photo} size="md" own={answer.mine} />
            <p className="min-w-0 flex-1 truncate text-sm">
              <span className="font-semibold">{answer.mine ? "You" : answer.name}</span>
              <span className="text-text-muted">{` · ${ago}`}</span>
            </p>
          </div>

          <Gap />
          {/* The cover's row: its height is the cover's size (size-[100cqh]). */}
          <div
            data-part="stage"
            className="relative [container-type:size]"
            style={{ flex: "1 0 0px", minHeight: ART_FLOOR, maxHeight: ART_LIMIT }}
          >
            <StoryArrow side="back" inactive={index === 0} onStep={() => arrow("back")} />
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
            <StoryArrow side="next" last={index + 1 >= queue.length} onStep={() => arrow("next")} />
          </div>
          <Gap />

          {/* The heart and the number of likes, just above the title. */}
          <MixLikes key={answer.id} answer={answer} likes={likes} you={you} />

          {/* With comments, a little space under it for "N comments"'s tap area. */}
          <div data-part="song" className={`flex shrink-0 items-end gap-3 ${count > 0 ? "pb-3" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-1.5 text-lg leading-tight font-semibold">
                <span className="truncate">{answer.title}</span>
                {answer.explicit && <ExplicitBadge />}
              </p>
              <p className="truncate text-sm text-text-muted">{answer.artist}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <SpotifyPill href={spotify} song={song} mixAnswerId={answer.id} />
              {/* Only when there are comments: nothing at all otherwise. Its
                  tap area, 44px tall, fills the space between Open in Spotify
                  (gap-1) and what's under it (pb-3, then at least mt-2.5),
                  never over them. */}
              {count > 0 && (
                <button
                  type="button"
                  data-part="comment-count"
                  onClick={toComments}
                  className="relative rounded-full px-1 text-[13px] leading-[18px] font-semibold text-mix-accent after:absolute after:-inset-x-3 after:-top-1 after:-bottom-[22px] after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
                >
                  {count === 1 ? "1 comment" : `${count} comments`}
                </button>
              )}
            </div>
          </div>

          {detail.caption && <p className="mt-2.5 shrink-0 text-[15px] leading-snug break-words text-text-2">{detail.caption}</p>}
          <div aria-hidden="true" className="mt-3.5 h-px shrink-0 bg-mix-rule" />
        </div>

        <MixCommentList
          ref={commentsRef}
          comments={theirs}
          now={now}
          openThreads={openThreads}
          onToggleThread={toggleThread}
          onReply={replyTo}
        />
      </div>

      <MixCommentBox
        draft={drafts[answer.id] ?? EMPTY_DRAFT}
        onType={(text) => changeDraft(answer.id, (draft) => ({ ...draft, text }))}
        onPost={postComment}
        onStopReplying={() => changeDraft(answer.id, (draft) => ({ ...draft, replyTo: null }))}
        onChooseGif={(gif) => changeDraft(answer.id, (draft) => ({ ...draft, gif }))}
      />
    </div>
  );
}

// The clear space above or below the cover: GAP_MIN to start with, then
// first to grow (its grow factor dwarfs the cover's), up to GAP.
function Gap() {
  return <span aria-hidden="true" className="block" style={{ flex: `1000 0 ${STORY.gapMin}px`, maxHeight: STORY.gap }} />;
}

// A faint arrow at one side of the cover (Lewis, 15 December 2026: a friend
// couldn't tell how to move between answers), in the play button's
// see-through style: a 44px target round a 34px circle. "Previous answer" is
// dimmed and does nothing on the first answer (going back from it stays
// there, and it doesn't react to a press): aria-disabled rather than
// disabled, so it keeps the keyboard's focus when going back lands there. On the last answer the right one goes
// back to everyone's answers, as tapping the right side does.
function StoryArrow({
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
function SleevePlay({ audio, song }: { audio: StoryAudio; song: string }) {
  const [progress, setProgress] = useState(0);
  const { watchProgress } = audio;
  useEffect(() => watchProgress(setProgress), [watchProgress]);
  const circumference = 2 * Math.PI * 46;
  const playing = audio.status !== "stopped";

  return (
    <button
      type="button"
      onClick={audio.toggle}
      aria-label={playing ? `Pause the preview of ${song}` : `Play a 30-second preview of ${song}`}
      className={`relative grid size-16 place-items-center rounded-full active:scale-95 ${FAINT}`}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="currentColor"
          strokeOpacity={progress > 0 ? 0.7 : 0}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          className="transition-[stroke-dashoffset] duration-300 ease-linear"
        />
      </svg>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7" fill="currentColor">
        {audio.status === "playing" ? (
          <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
        ) : audio.status === "loading" ? (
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
  );
}

// The small mute switch: a 44px target round a 32px faint circle, in the
// same see-through style as the play button. Remembered on this device.
function MuteButton({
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

function isTyping(element: Element | null): boolean {
  return element instanceof HTMLElement && element.matches("input, textarea, [contenteditable]");
}
