"use client";

import type { Ref } from "react";
import { Avatar } from "@/components/avatar";
import { CommentGifImage } from "@/features/gifs/comment-gif";
import { CommentThreads, postedAgo } from "@/features/reactions/comment-threads";
import { ReplyButton } from "@/features/reactions/replies";
import type { Comment } from "@/features/reactions/types";
import type { OpenThreads } from "@/features/reactions/use-comments";

// The comments under a story (after the line under its caption), oldest
// first: each with its writer's photo, their name in bold then their words,
// any GIF, and when underneath, beside "Reply". A comment's replies show
// under it once "View N replies" is tapped. With none, nothing at all (Lewis,
// 15 December 2026). `ref` is where "N comments" scrolls to, which it can
// focus.
//
// They work as on Feed posts (src/features/reactions), but can't be deleted,
// names aren't links (the stories stay open), and only someone replied to is
// notified.
export function MixCommentList({
  comments,
  now,
  ref,
  threads,
  onReply,
}: {
  comments: Comment[];
  now: number;
  ref?: Ref<HTMLElement>;
  threads: OpenThreads;
  onReply: (comment: Comment) => void;
}) {
  if (comments.length === 0) return null;
  return (
    <section ref={ref} tabIndex={-1} data-part="comments" aria-labelledby="mix-comments-title" className="px-4 pt-1 pb-5 outline-none">
      <h3 id="mix-comments-title" className="sr-only">
        Comments
      </h3>
      <CommentThreads comments={comments} threads={threads} indent="pl-[2.375rem]" className="flex flex-col gap-3.5">
        {(comment) => <MixComment comment={comment} now={now} onReply={onReply} />}
      </CommentThreads>
    </section>
  );
}

function MixComment({ comment, now, onReply }: { comment: Comment; now: number; onReply: (comment: Comment) => void }) {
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
            {comment.pending ? "Posting…" : postedAgo(comment.postedAt, now)}
          </span>
          {!comment.pending && <ReplyButton onReply={() => onReply(comment)} />}
        </p>
      </div>
    </div>
  );
}
