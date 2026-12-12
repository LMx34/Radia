"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { REVEAL_SCHEDULE } from "@/config";
import { SpotifyPill } from "@/features/posts/spotify-pill";
import { describeAgo } from "@/features/reveal/weekly-time";
import { PreviewButton } from "@/features/pick/preview-button";
import { EMPTY_DRAFT, MixCommentBox, MixCommentList, useMixComments, type CommentDraft } from "./comments-view";
import { PlainDisc } from "./disc";
import type { AnswerDetails, RackComment } from "./load-rack";
import { stepFrom, tapSide } from "./player";
import type { RackAnswer } from "./rack";

// The stories: one answer at a time, tapped through. Tapping the right half
// of the story goes on, the left half goes back, and after the last answer
// it returns to the rack. Under the story are its comments, on the same
// screen (scroll down for more), with the comment box pinned at the bottom.
// The preview plays only when its button (over the middle of the sleeve) is
// tapped. While you're typing a comment, a tap on the story only puts the
// keyboard away.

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
  // Each answer's comment box keeps its own words, so a draft (or a comment
  // that couldn't be posted) stays with the answer it was written for.
  const [drafts, setDrafts] = useState<Record<string, CommentDraft>>({});
  // Whether you were typing when the story was pressed (by the time the tap
  // arrives, the press has already taken the focus away).
  const typingAtPress = useRef(false);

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

  function changeDraft(id: string, change: (draft: CommentDraft) => CommentDraft) {
    setDrafts((all) => ({ ...all, [id]: change(all[id] ?? EMPTY_DRAFT) }));
  }

  function postComment(text: string) {
    const id = answer.id;
    changeDraft(id, () => EMPTY_DRAFT);
    post(id, text, (error) => changeDraft(id, (draft) => ({ text: draft.text || text, error })));
  }

  // Taps on the story move between answers; taps on its buttons and links,
  // and anywhere in the comments, don't. While you're typing, a tap only
  // puts the keyboard away.
  function press() {
    typingAtPress.current = isTyping(document.activeElement);
  }
  function tap(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (typingAtPress.current) {
      typingAtPress.current = false;
      const field = document.activeElement;
      if (isTyping(field)) (field as HTMLElement).blur();
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    step(tapSide(event.clientX, box.left, box.width));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} data-pull-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          data-part="player"
          onPointerDown={press}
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
                {detail.previewSources.length > 0 && (
                  <span className="absolute inset-0 grid place-items-center">
                    <PreviewButton key={answer.id} sources={detail.previewSources} song={song} size="xl" look="faint" />
                  </span>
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
            <SpotifyPill href={spotify} song={song} />
          </div>

          {detail.caption && <p className="text-sm break-words text-text-2">{`“${detail.caption}”`}</p>}
          {detail.previewSources.length === 0 && <p className="text-xs text-text-muted">No preview for this one</p>}
        </div>

        <MixCommentList comments={theirs} now={now} />
      </div>

      <MixCommentBox
        draft={drafts[answer.id] ?? EMPTY_DRAFT}
        onType={(text) => changeDraft(answer.id, (draft) => ({ ...draft, text }))}
        onPost={postComment}
      />
    </div>
  );
}

function isTyping(element: Element | null): boolean {
  return element instanceof HTMLElement && element.matches("input, textarea, [contenteditable]");
}
