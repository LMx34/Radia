"use client";

import { useState, type Ref } from "react";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { CommentGifImage } from "@/features/gifs/comment-gif";
import { CommentHeart, CommentLikeNotes } from "@/features/reactions/comment-heart";
import { mostLikedFirst } from "@/features/reactions/comment-order";
import { CommentThreads, postedAgo } from "@/features/reactions/comment-threads";
import { AddFriend, NotFriendNote } from "@/features/reactions/not-friend";
import { authorOf, isNotFriend } from "@/features/reactions/people";
import { ReplyButton } from "@/features/reactions/replies";
import type { Comment } from "@/features/reactions/types";
import { useCommentLike } from "@/features/reactions/use-comment-like";
import type { OpenThreads } from "@/features/reactions/use-comments";
import { setMixCommentLike } from "./view-actions";

// The comments under a story (after the line under its caption), most
// liked first, in the order set when the story opened (give it a `key` for
// each answer): each with its writer's photo, their name in bold then their words,
// any GIF, and when underneath, beside "Reply", and a
// small heart at the right. A comment's replies show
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
  isYours,
  now,
  ref,
  threads,
  onReply,
}: {
  comments: Comment[];
  youId: string;
  isYours: boolean; // the answer they're on
  now: number;
  ref?: Ref<HTMLElement>;
  threads: OpenThreads;
  onReply: (comment: Comment) => void;
}) {
  const [opened] = useState(() => mostLikedFirst(comments));
  if (comments.length === 0) return null;
  return (
    <section ref={ref} tabIndex={-1} data-part="comments" aria-labelledby="mix-comments-title" className="px-4 pt-1 pb-5 outline-none">
      <h3 id="mix-comments-title" className="sr-only">
        Comments
      </h3>
      <CommentThreads
        comments={comments}
        opened={opened}
        youId={youId}
        threads={threads}
        indent="pl-[2.375rem]"
        className="flex flex-col gap-3.5"
      >
        {(comment) => <MixComment comment={comment} youId={youId} isYours={isYours} now={now} onReply={onReply} />}
      </CommentThreads>
    </section>
  );
}

function MixComment({
  comment,
  youId,
  isYours,
  now,
  onReply,
}: {
  comment: Comment;
  youId: string;
  isYours: boolean;
  now: number;
  onReply: (comment: Comment) => void;
}) {
  const like = useCommentLike(comment, { youId, isYours, save: (id, liked) => setMixCommentLike(id, liked) });
  const notFriend = isNotFriend(authorOf(comment), youId);
  const profile = comment.name === null ? null : `/people/${comment.authorId}`;
  const photo = <Avatar name={comment.name ?? "?"} photo={comment.photo} size="sm" />;
  return (
    <div
      data-comment
      data-not-friend={notFriend ? "" : undefined}
      data-pending={comment.pending ? comment.id : undefined}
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
            <Link href={profile} className="font-semibold hover:text-lilac-hover">
              {comment.name}
              {notFriend && <NotFriendNote />}
            </Link>
          ) : (
            <span className="font-semibold">Someone</span>
          )}{" "}
          <span className="text-text-2">{comment.body}</span>
        </p>
        {comment.gif && <CommentGifImage gif={comment.gif} />}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-text-muted">
          <span>
            {comment.pending ? "Posting…" : postedAgo(comment.postedAt, now)}
          </span>
          {!comment.pending && <ReplyButton onReply={() => onReply(comment)} />}
          {notFriend && <AddFriend key={comment.relation} person={authorOf(comment)} />}
          <CommentLikeNotes like={like} />
        </div>
      </div>
      {!comment.pending && (
        <div className="-my-3 -mr-2.5 -ml-1.5 shrink-0 self-start">
          <CommentHeart name={comment.name ?? "Someone"} like={like} />
        </div>
      )}
    </div>
  );
}
