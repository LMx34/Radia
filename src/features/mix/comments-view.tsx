"use client";

import { startTransition, useOptimistic, useState, type FormEvent, type Ref } from "react";
import { Avatar } from "@/components/avatar";
import { RepliesList, ReplyButton, ReplyingBar, ViewRepliesButton } from "@/components/comment-replies";
import { REVEAL_SCHEDULE } from "@/config";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { describeAgo } from "@/features/reveal/weekly-time";
import { threadComments } from "@/lib/comment-threads";
import { typedLimit } from "@/lib/text-length";
import type { CommentGif } from "@/lib/gifs";
import { AttachedGif, CommentGifImage, GifPill } from "@/features/gifs/comment-gif";
import { GifPicker } from "@/features/gifs/picker";
import { rememberGif } from "@/features/gifs/recent";
import type { RackComment } from "./load-rack";
import { postMixComment } from "./view-actions";

// Comments on the answer the player is showing, on the same screen: the list
// under the story (after the line under its caption), and the box pinned at
// the bottom of the pop-out. Posting
// shows your comment at once and saves it in the background; if it can't be
// saved, it goes again and your words return to that answer's box. Comments
// can't be deleted, and nobody is notified.
//
// Replies (Lewis, 20 December 2026), as on Feed posts: "Reply" under a
// comment puts the box into reply mode ("Replying to Sam ×"); replies are one
// level deep, shown under their comment once "View N replies" is tapped,
// indented with a step arrow. The person replied to is notified.
//
// GIFs (Lewis, 21 December 2026), as on Feed posts: the "GIF" pill in the
// box opens the GIF picker, and a comment's GIF shows under its words.

export type ShownComment = RackComment & { pending?: boolean };

type You = { id: string; name: string; photo: string | null };

// Every answer's comments (oldest first), with any you've just posted on top.
export function useMixComments(comments: RackComment[], you: You) {
  const [shown, add] = useOptimistic<ShownComment[], ShownComment>(comments, (current, next) => [...current, next]);

  // `replyTo` is the comment or reply tapped: the reply goes under the
  // thread's original comment.
  function post(
    answerId: string,
    text: string,
    onFail: (error: string) => void,
    replyTo?: ShownComment | null,
    gif?: CommentGif | null,
  ) {
    const pending: ShownComment = {
      id: `pending-${Date.now()}`,
      answerId,
      authorId: you.id,
      name: you.name,
      photo: you.photo,
      body: text.trim(),
      postedAt: Date.now(),
      parentId: replyTo ? (replyTo.parentId ?? replyTo.id) : null,
      gif: gif ?? null,
      pending: true,
    };
    startTransition(async () => {
      add(pending);
      let error: string | undefined;
      try {
        ({ error } = gif
          ? await postMixComment(answerId, text, replyTo?.id, gif)
          : replyTo
            ? await postMixComment(answerId, text, replyTo.id)
            : await postMixComment(answerId, text));
      } catch {
        error = "We couldn’t post your comment. Please check your connection and try again.";
      }
      if (error) onFail(error);
      // Recent is the GIFs you've posted, so only once it's saved.
      else if (gif) rememberGif(gif);
    });
  }

  return { shown, post };
}

// The comments under the story, oldest first: each with its writer's photo,
// their name in bold then their words, and when underneath, beside "Reply".
// A comment's replies show under it once "View N replies" is tapped. With
// none, nothing at all (Lewis, 15 December 2026). `ref` is where "N comments"
// scrolls to, which it can focus.
export function MixCommentList({
  comments,
  now,
  ref,
  openThreads = new Set(),
  onToggleThread = () => {},
  onReply = () => {},
}: {
  comments: ShownComment[];
  now: number;
  ref?: Ref<HTMLElement>;
  openThreads?: ReadonlySet<string>; // original comments whose replies are showing
  onToggleThread?: (commentId: string) => void;
  onReply?: (comment: ShownComment) => void;
}) {
  if (comments.length === 0) return null;
  return (
    <section ref={ref} tabIndex={-1} data-part="comments" aria-labelledby="mix-comments-title" className="px-4 pt-1 pb-5 outline-none">
      <h3 id="mix-comments-title" className="sr-only">
        Comments
      </h3>
      <ul data-comments className="flex flex-col gap-3.5">
        {threadComments(comments).map(({ comment, replies }) => {
          const open = openThreads.has(comment.id);
          return (
            <li key={comment.id} data-thread>
              <MixComment comment={comment} now={now} onReply={onReply} />
              {replies.length > 0 && (
                <div className="pl-[2.375rem]">
                  <ViewRepliesButton count={replies.length} open={open} onToggle={() => onToggleThread(comment.id)} />
                  {open && (
                    <RepliesList to={comment.name ?? "Someone"}>
                      {replies.map((reply) => (
                        <MixComment key={reply.id} comment={reply} now={now} onReply={onReply} />
                      ))}
                    </RepliesList>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MixComment({ comment, now, onReply }: { comment: ShownComment; now: number; onReply: (comment: ShownComment) => void }) {
  return (
    <div data-comment className={`flex gap-2.5 ${comment.pending ? "opacity-60" : ""}`}>
      <Avatar name={comment.name ?? "?"} photo={comment.photo} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug break-words whitespace-pre-line">
          <span className="font-semibold">{comment.name ?? "Someone"}</span> <span className="text-text-2">{comment.body}</span>
        </p>
        {comment.gif && <CommentGifImage gif={comment.gif} />}
        <p className="mt-0.5 flex items-center gap-3 text-xs text-text-muted">
          <span>
            {comment.pending
              ? "Posting…"
              : describeAgo(comment.postedAt, Math.max(now, comment.postedAt), REVEAL_SCHEDULE.timeZone)}
          </span>
          {!comment.pending && <ReplyButton onReply={() => onReply(comment)} />}
        </p>
      </div>
    </div>
  );
}

// What's in an answer's comment box: your words so far, and why the last
// comment couldn't be posted, if it couldn't.
// `replyTo`: the comment or reply it's answering, in reply mode; `gif`: the
// GIF chosen for it.
export type CommentDraft = { text: string; error: string | null; replyTo?: ShownComment | null; gif?: CommentGif | null };
export const EMPTY_DRAFT: CommentDraft = { text: "", error: null };

// The box for writing a comment, pinned at the bottom with a thin line above
// it: 40px tall with one line, growing as you write more. Its words belong
// to one answer (the player keeps a draft for each), so they never follow
// you to another answer.
export function MixCommentBox({
  draft,
  onType,
  onPost,
  onStopReplying = () => {},
  onChooseGif = () => {},
}: {
  draft: CommentDraft;
  onType: (text: string) => void;
  onPost: (text: string) => void;
  onStopReplying?: () => void;
  onChooseGif?: (gif: CommentGif | null) => void;
}) {
  const { text, error } = draft;
  const gif = draft.gif ?? null;
  const [picking, setPicking] = useState(false);
  const empty = text.trim() === "" && !gif;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (empty) return;
    onPost(text);
  }

  return (
    <>
      <form onSubmit={submit} data-comment-box className="shrink-0 border-t border-divider px-4 pt-2 pb-2">
        {draft.replyTo && <ReplyingBar name={draft.replyTo.name ?? "Someone"} onCancel={onStopReplying} />}
        <label htmlFor="mix-comment" className="sr-only">
          Add a comment
        </label>
        {gif && <AttachedGif gif={gif} onRemove={() => onChooseGif(null)} />}
        <div className="flex items-end gap-2">
          <div className="flex min-h-10 min-w-0 flex-1 items-end rounded-[20px] border border-line-strong bg-surface pr-3 transition focus-within:border-focus">
            <textarea
              id="mix-comment"
              name="body"
              rows={1}
              value={text}
              onChange={(event) => onType(event.target.value)}
              maxLength={typedLimit(MAX_COMMENT_LENGTH)}
              placeholder={draft.replyTo ? "Add a reply…" : "Add a comment…"}
              className="max-h-32 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-[7px] pl-4 text-base text-text outline-none field-sizing-content placeholder:text-text-muted"
            />
            <span className="flex h-10 items-center pl-2">
              <GifPill onClick={() => setPicking(true)} />
            </span>
          </div>
          <button
            type="submit"
            disabled={empty}
            aria-label="Post comment"
            className="relative grid size-10 shrink-0 place-items-center rounded-full bg-lilac text-on-lilac transition after:absolute after:-inset-0.5 after:content-[''] hover:bg-lilac-hover active:scale-95 disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />
            </svg>
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-1 px-2 text-sm text-rose-tint-text">
            {error}
          </p>
        )}
      </form>
      {picking && <GifPicker onChoose={onChooseGif} onClose={() => setPicking(false)} />}
    </>
  );
}
