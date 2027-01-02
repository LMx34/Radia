"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { recordMixListen } from "@/features/analytics/mix-events";
import { SpotifyPill } from "@/features/posts/spotify-pill";
import { CommentBox } from "@/features/reactions/comment-box";
import { postedAgo } from "@/features/reactions/comment-threads";
import type { Row } from "@/lib/db/types";
import { scrollSmoothly } from "@/lib/smooth-scroll";
import { MixCommentList } from "./comments-view";
import type { AnswerDetails, RackComment, RackLike } from "./load-rack";
import { MixLikes } from "./likes";
import { PANEL, PanelScroll } from "./panel-scroll";
import { PromptCard } from "./prompt-card";
import type { RackAnswer } from "./rack";
import type { StoryAudio } from "./story-audio";
import { STORY_HEIGHT, STORY_HEIGHT_WITH_COMMENTS } from "./story-sizes";
import { StoryStage } from "./story-stage";
import { COMMENT_BOX, useStoryComments } from "./use-story-comments";
import { useStorySteps } from "./use-story-steps";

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
  const steps = useStorySteps({ root, queue, index, details, audio, onIndex, onRack });
  const discussion = useStoryComments(answer?.id ?? "", comments, you);
  const posting = discussion.comments.findLast((comment) => comment.pending)?.id;

  // Every cover in the queue, fetched now, so moving on never waits for one.
  useEffect(() => {
    for (const item of queue) {
      if (!item.albumArt) continue;
      const image = new window.Image();
      image.src = item.albumArt;
    }
  }, [queue]);

  // A new answer on screen: it counts as viewed, and the story is back at
  // the top.
  const onScreen = useEffectEvent(onShown);
  useEffect(() => {
    if (!answer) return;
    onScreen(answer);
    scroller.current?.scrollTo({ top: 0 });
  }, [answer]);

  // An answer's preview that's playing (by itself or after a tap) counts as
  // heard, for the admin centre (the database keeps the first per answer).
  const playingId = answer && audio.status === "playing" ? answer.id : null;
  useEffect(() => {
    if (playingId) recordMixListen(playingId);
  }, [playingId]);

  // After you post, show your comment (on top) or reply (in its thread), a
  // little way down the story.
  useEffect(() => {
    const box = scroller.current;
    const row = posting && box?.querySelector(`[data-pending="${posting}"]`);
    if (!box || !row) return;
    const down = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
    scrollSmoothly(box, box.scrollTop + down - box.clientHeight / 4);
  }, [posting]);

  if (!answer) return null;
  const detail = details[answer.id] ?? NO_DETAILS;
  const spotify = detail.spotifyUrl || `https://open.spotify.com/track/${answer.trackId}`;
  const ago = postedAgo(answer.createdAt, now);
  const song = `${answer.title} by ${answer.artist}`;

  // "N comments": down to the comments (only the story's own scrolling part
  // moves, never the page behind the pop-out), and the keyboard's focus
  // with them.
  function toComments() {
    const box = scroller.current;
    const list = commentsRef.current;
    if (!box || !list) return;
    scrollSmoothly(box, box.scrollTop + list.getBoundingClientRect().top - box.getBoundingClientRect().top);
    list.focus({ preventScroll: true });
  }

  const { draft, changeDraft } = discussion;
  const count = discussion.comments.length;

  return (
    <div ref={root} className={PANEL}>
      {/* Each new answer, for screen readers. */}
      <p aria-live="polite" className="sr-only">
        {`${answer.mine ? "Your" : `${answer.name}’s`} answer, ${index + 1} of ${queue.length}`}
      </p>
      {/* An unposted comment isn't thrown away. */}
      <PanelScroll ref={scroller} flush keepOpen={draft.text.trim() !== "" || Boolean(draft.gif)}>
        {/* The story, filling the screen down to the comment box. The cover
            and the space either side of it take what the rest leaves: the
            spaces grow first (up to GAP), then the cover (up to its limit),
            so on a short screen the cover gives way before the spaces do. */}
        <div
          data-part="player"
          onPointerDown={steps.press}
          onClick={steps.tap}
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

          <StoryStage
            answer={answer}
            song={song}
            hasPreview={detail.previewSources.length > 0}
            audio={audio}
            first={index === 0}
            last={index + 1 >= queue.length}
            onArrow={steps.arrow}
          />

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
          key={answer.id}
          ref={commentsRef}
          comments={discussion.comments}
          youId={you.id}
          isYours={answer.mine}
          now={now}
          threads={discussion.threads}
          onReply={discussion.replyTo}
        />
      </PanelScroll>

      {/* Pinned at the bottom with a thin line above it. */}
      <CommentBox
        id={COMMENT_BOX}
        size="sm"
        className="shrink-0 border-t border-divider px-4 pt-2 pb-2"
        draft={draft}
        onText={(text) => changeDraft((current) => ({ ...current, text }))}
        onGif={(gif) => changeDraft((current) => ({ ...current, gif }))}
        onStopReplying={() => changeDraft((current) => ({ ...current, replyTo: null }))}
        onPost={discussion.postDraft}
      />
    </div>
  );
}
