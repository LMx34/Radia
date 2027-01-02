"use client";

import type { Ref } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { CommentGifImage } from "@/features/gifs/comment-gif";
import { CommentThreads, postedAgo } from "@/features/reactions/comment-threads";
import { AddFriend, NOT_FRIEND_NAME, NotFriendNote } from "@/features/reactions/not-friend";
import { authorOf, isNotFriend } from "@/features/reactions/people";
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
// and only someone replied to is notified. Names lead to profiles, leaving the
// stories: Back returns to the Mix.
export function MixCommentList({
  comments,
  youId,
  now,
  ref,
  threads,
  onReply,
}: {
  comments: Comment[];
  youId: string;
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
        {(comment) => <MixComment comment={comment} youId={youId} now={now} onReply={onReply} />}
      </CommentThreads>
    </section>
  );
}

function MixComment({
  comment,
  youId,
  now,
  onReply,
}: {
  comment: Comment;
  youId: string;
  now: number;
  onReply: (comment: Comment) => void;
}) {
  const notFriend = isNotFriend(authorOf(comment), youId);
  const profile = comment.name === null ? null : `/people/${comment.authorId}`;
  const photo = <Avatar name={comment.name ?? "?"} photo={comment.photo} size="sm" />;
  return (
    <div
      data-comment
      data-not-friend={notFriend ? "" : undefined}
      className={`flex gap-2.5 ${comment.pending ? "opacity-60" : ""}`}
    >
      {profile ? (
        <Link href={profile} tabIndex={-1} aria-hidden="true" className="shrink-0 self-start">
          {photo}
        </Link>
      ) : (
        photo
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug break-words whitespace-pre-line">
          {profile ? (
            <Link href={profile} className={`font-semibold hover:text-lilac-hover${notFriend ? ` ${NOT_FRIEND_NAME}` : ""}`}>
              {comment.name}
              {notFriend && <NotFriendNote />}
            </Link>
          ) : (
            <span className="font-semibold">Someone</span>
          )}{" "}
          <span className="text-text-2">{comment.body}</span>
        </p>
        {comment.gif && <CommentGifImage gif={comment.gif} />}
        <div className="mt-0.5 flex items-center gap-3 text-xs text-text-muted">
          <span>
            {comment.pending ? "Posting…" : postedAgo(comment.postedAt, now)}
          </span>
          {!comment.pending && <ReplyButton onReply={() => onReply(comment)} />}
          {notFriend && <AddFriend key={comment.relation} person={authorOf(comment)} />}
        </div>
      </div>
    </div>
  );
}
