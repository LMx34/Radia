"use client";

import Link from "next/link";
import { CAPS_LABEL } from "@/components/buttons";
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { postComment, removeComment } from "@/features/posts/actions";
import { Avatar } from "@/components/avatar";
import { BottomSheet } from "@/components/bottom-sheet";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { CommentGifImage, GifLabel } from "@/features/gifs/comment-gif";
import { CommentBox } from "@/features/reactions/comment-box";
import { CommentThreads, postedAgo } from "@/features/reactions/comment-threads";
import { EMPTY_DRAFT, restoreDraft, threadOf, type CommentDraft } from "@/features/reactions/draft";
import { AddFriend, NOT_FRIEND_NAME, NotFriendNote } from "@/features/reactions/not-friend";
import { authorOf, isNotFriend } from "@/features/reactions/people";
import { ReplyButton } from "@/features/reactions/replies";
import type { Comment, Person } from "@/features/reactions/types";
import { useInstantComments, useOpenThreads, type OpenThreads } from "@/features/reactions/use-comments";

// Comments on a post. On the Feed they open in a sheet that slides up over
// it (the comment button, "View all N comments" and "Add a comment…" all
// open it), so you never leave the Feed. On a post's own page they're listed
// under the post.
//
// Posting is instant on screen: your comment appears, the box clears, and
// the post's latest comments and count update, while it saves in the
// background. If it can't be saved, it disappears again and your words go
// back in the box with a note. Deleting works the same way.
//
// Replies (Lewis, 20 December 2026): "Reply" under a comment puts the box
// into reply mode ("Replying to Sam ×"). Replies are one level deep, shown
// under their comment once "View N replies" is tapped, indented with a step
// arrow. Your new reply opens its thread. Deleting a comment deletes its
// replies (the database does that), and the sheet asking first says so.
//
// GIFs (Lewis, 21 December 2026): the "GIF" pill in the box opens the GIF
// picker; the GIF chosen goes with the words, or on its own, and shows under
// them. The Feed's preview shows a "GIF" label rather than the picture.
//
// What it shares with the Midweek Mix's comments (saving in the background,
// threads, the box) is in src/features/reactions.

export type PostComment = Comment;

type Comments = {
  comments: PostComment[]; // oldest first, as shown now
  you: Person;
  author: string; // whose post it is
  isYourPick: boolean;
  canComment: boolean;
  inline: boolean;
  now: number;
  boxId: string;
  note: string | null; // e.g. a delete that didn't work
  replying: PostComment | null; // the comment or reply the box is answering
  replyTo: (comment: PostComment) => void;
  stopReplying: () => void;
  threads: OpenThreads; // which replies are showing
  open: (withKeyboard: boolean) => void;
  close: () => void;
  post: (draft: CommentDraft, onFail: (error: string) => void) => void;
  remove: (comment: PostComment) => void;
};

const CommentsContext = createContext<Comments | null>(null);

export function PostComments({
  pickId,
  author,
  comments,
  you,
  isYourPick,
  canComment = true,
  now,
  inline = false,
  children,
}: {
  pickId: string;
  author: string;
  comments: PostComment[];
  you: Person;
  isYourPick: boolean;
  canComment?: boolean; // false until the pick is revealed
  now: number; // for "2h ago" and so on
  inline?: boolean; // on the post's own page, rather than the Feed
  children: ReactNode;
}) {
  const { shown, ...saving } = useInstantComments(comments, you);
  const threads = useOpenThreads();
  const [sheet, setSheet] = useState<"read" | "write" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PostComment | null>(null); // asking "Delete this comment?"
  const [replying, setReplying] = useState<PostComment | null>(null);
  const boxId = useId();

  function open(withKeyboard: boolean) {
    if (inline) {
      // The comments are already on the page: go to the box.
      const box = document.getElementById(boxId);
      const target = box ?? document.getElementById("comments");
      target?.scrollIntoView({ block: "center" });
      box?.focus({ preventScroll: true });
      return;
    }
    // Opened (and its box focused) within this tap, so an iPhone brings up
    // the keyboard straight away.
    flushSync(() => setSheet(withKeyboard && canComment ? "write" : "read"));
  }

  // Closing the sheet also leaves reply mode, so the next comment isn't a
  // reply by accident.
  function closeSheet() {
    setSheet(null);
    setReplying(null);
  }

  // Reply mode, with the box ready to write in.
  function replyTo(comment: PostComment) {
    setReplying(comment);
    if (inline || sheet) {
      if (typeof document !== "undefined") document.getElementById(boxId)?.focus();
    } else {
      open(true);
    }
  }

  function post(draft: CommentDraft, onFail: (error: string) => void) {
    const target = draft.replyTo;
    setNote(null);
    setReplying(null);
    if (target) threads.show(threadOf(target));
    saving.post(draft, {
      place: (comment) => comment,
      save: (...sent) => postComment(pickId, ...sent),
      onFail: (error) => {
        // Back to replying, with your words (onFail) and the note.
        if (target) setReplying(target);
        onFail(error);
      },
    });
  }

  function remove(comment: PostComment) {
    setNote(null);
    saving.remove(comment.id, {
      save: () => removeComment(comment.id),
      onFail: () => setNote("We couldn’t delete that comment. Please try again."),
    });
  }

  return (
    <CommentsContext
      value={{
        comments: shown,
        you,
        author,
        isYourPick,
        canComment,
        inline,
        now,
        boxId,
        note,
        replying,
        replyTo,
        stopReplying: () => setReplying(null),
        threads,
        open,
        close: closeSheet,
        post,
        remove: setDeleting, // asks first
      }}
    >
      {/* The sheet is a modal dialog (drawn on top whatever its place), and
          comes before the post's preview, so it's first in reading order. */}
      {sheet && (
        <BottomSheet
          title="Comments"
          tall
          onClose={closeSheet}
          focusOnOpen={sheet === "write" ? "textarea" : undefined}
          footer={canComment ? <PostCommentBox /> : undefined}
        >
          <CommentList />
        </BottomSheet>
      )}
      {children}
      {deleting && (
        <ConfirmSheet
          title="Delete this comment?"
          message={repliesNote(deleting.parentId === null ? shown.filter((c) => c.parentId === deleting.id).length : 0)}
          confirmLabel="Delete"
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </CommentsContext>
  );
}

// The speech bubble in a post's action row: opens the comments with the
// keyboard up, ready to write.
export function CommentButton() {
  const comments = useContext(CommentsContext);
  if (!comments) return null;
  return (
    <button
      type="button"
      data-action="comments"
      aria-label={`Comment on ${comments.author}’s pick`}
      onClick={() => comments.open(true)}
      className="grid size-11 place-items-center rounded-full text-text transition hover:text-lilac-hover active:scale-90"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" />
      </svg>
    </button>
  );
}

// Under a post on the Feed: the latest comments (each cut off after two
// lines), then "View all N comments" if there are more, or a quiet "Add a
// comment…" if there are none. Tapping it opens the comments.
export function CommentsPreview() {
  const comments = useContext(CommentsContext);
  if (!comments || comments.inline) return null;
  const all = comments.comments;
  // Only original comments, never replies; "View all" counts both.
  const latest = all.filter((comment) => comment.parentId === null).slice(-2);
  return (
    <button
      type="button"
      data-comments-preview
      onClick={() => comments.open(all.length === 0)}
      className="mt-2 block w-full space-y-1 text-left text-[0.8125rem] leading-snug"
    >
      {latest.map((comment) => (
        <span key={comment.id} className="line-clamp-2 break-words text-text-muted">
          <PreviewName comment={comment} you={comments.you} />{" "}
          {comment.body.replace(/\s+/g, " ")}
          {comment.gif && <GifLabel />}
        </span>
      ))}
      {all.length > latest.length && <span className="block text-text-muted">View all {all.length} comments</span>}
      {all.length === 0 && <span className="block text-text-muted/80">Add a comment…</span>}
    </button>
  );
}

function PreviewName({ comment, you }: { comment: PostComment; you: Person }) {
  const notFriend = isNotFriend(authorOf(comment), you.id);
  return (
    <>
      <span className={`font-semibold text-lilac${notFriend ? ` ${NOT_FRIEND_NAME}` : ""}`}>{comment.name ?? "Someone"}</span>
      {notFriend && <NotFriendNote />}
    </>
  );
}

// On a post's own page: the comments under the post, with the box below.
export function CommentsSection() {
  const comments = useContext(CommentsContext);
  if (!comments) return null;
  const count = comments.comments.length;
  return (
    <section id="comments" className="mt-6 scroll-mt-4">
      <h2 className={CAPS_LABEL}>
        Comments{count > 0 ? ` (${count})` : ""}
      </h2>
      <CommentList />
      {comments.canComment && (
        <div className="mt-4">
          <PostCommentBox />
        </div>
      )}
    </section>
  );
}

function CommentList() {
  const comments = useContext(CommentsContext);
  const listRef = useRef<HTMLUListElement>(null);
  const shownBefore = useRef(0);
  const count = comments?.comments.length ?? 0;

  // In the sheet, start at the newest comments (by the box), and follow any
  // you add.
  useLayoutEffect(() => {
    const body = listRef.current?.closest<HTMLElement>("[data-sheet-body]");
    if (body && count >= shownBefore.current) body.scrollTop = body.scrollHeight;
    shownBefore.current = count;
  }, [count]);

  if (!comments) return null;
  return (
    <>
      {comments.note && (
        <p role="status" className="mt-2 text-sm text-rose-tint-text">
          {comments.note}
        </p>
      )}
      {count === 0 ? (
        <p className="py-4 text-sm text-text-muted">
          {comments.canComment ? "No comments yet. Start the conversation!" : "Comments open once it’s revealed."}
        </p>
      ) : (
        <CommentThreads
          ref={listRef}
          comments={comments.comments}
          threads={comments.threads}
          indent="pl-11"
          className="flex flex-col gap-4 py-3"
        >
          {(comment) => <CommentItem comment={comment} />}
        </CommentThreads>
      )}
    </>
  );
}

function CommentItem({ comment }: { comment: PostComment }) {
  const comments = useContext(CommentsContext);
  if (!comments) return null;
  const name = comment.name ?? "Someone";
  const profile = comment.name === null ? null : `/people/${comment.authorId}`;
  const notFriend = isNotFriend(authorOf(comment), comments.you.id);
  const canDelete = !comment.pending && (comment.authorId === comments.you.id || comments.isYourPick);
  return (
    <div
      data-comment
      data-not-friend={notFriend ? "" : undefined}
      className={`flex gap-3 ${comment.pending ? "opacity-60" : ""}`}
    >
      {profile ? (
        <Link href={profile} onClick={comments.close} tabIndex={-1} aria-hidden="true" className="shrink-0">
          <Avatar name={name} photo={comment.photo} size="sm" />
        </Link>
      ) : (
        <Avatar name="?" photo={null} size="sm" />
      )}
      <div className="min-w-0 flex-1">
        <NameLine aside={notFriend && <AddFriend key={comment.relation} person={authorOf(comment)} />}>
          {profile ? (
            <Link
              href={profile}
              onClick={comments.close}
              className={`font-semibold hover:text-lilac-hover${notFriend ? ` ${NOT_FRIEND_NAME}` : ""}`}
            >
              {name}
              {notFriend && <NotFriendNote />}
            </Link>
          ) : (
            <span className="font-semibold">{name}</span>
          )}
          <span className="text-text-muted">
            {" · "}
            {comment.pending ? (
              "posting…"
            ) : (
              <time dateTime={new Date(comment.postedAt).toISOString()}>
                {postedAgo(comment.postedAt, comments.now)}
              </time>
            )}
          </span>
        </NameLine>
        {comment.body && <p className="mt-0.5 break-words whitespace-pre-line text-text-2">{comment.body}</p>}
        {comment.gif && <CommentGifImage gif={comment.gif} />}
        {!comment.pending && comments.canComment && (
          <p className="mt-1">
            <ReplyButton onReply={() => comments.replyTo(comment)} />
          </p>
        )}
      </div>
      {canDelete && (
        <button
          type="button"
          aria-label="Delete comment"
          onClick={() => comments.remove(comment)}
          className="-my-2.5 -mr-2.5 grid size-11 shrink-0 place-items-center self-start rounded-full text-text-muted transition hover:bg-surface-raised hover:text-rose"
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
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        </button>
      )}
    </div>
  );
}

// A comment's first line: who and when, with "+ Add" beside it for someone who
// isn't your friend. (A form can't go inside a paragraph.)
function NameLine({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  if (!aside) return <p className="text-sm">{children}</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <p className="text-sm">{children}</p>
      {aside}
    </div>
  );
}

// The box for writing a comment. It clears as soon as you post (the comment
// appears straight away); if saving fails, your words come back with a note.
function PostCommentBox() {
  const comments = useContext(CommentsContext);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  if (!comments) return null;
  // Reply mode is the whole post's, as "Reply" is outside the box.
  const whole = { ...draft, replyTo: comments.replying };

  function post() {
    setDraft(EMPTY_DRAFT);
    comments?.post(whole, (error) => setDraft((current) => restoreDraft(current, whole, error)));
  }

  return (
    <CommentBox
      id={comments.boxId}
      draft={whole}
      onText={(text) => setDraft((current) => ({ ...current, text }))}
      onGif={(gif) => setDraft((current) => ({ ...current, gif }))}
      onStopReplying={comments.stopReplying}
      onPost={post}
    />
  );
}

// What "Delete this comment?" adds for a comment with replies.
function repliesNote(count: number): string | undefined {
  if (count === 0) return undefined;
  return count === 1 ? "Its reply will be deleted too." : `Its ${count} replies will be deleted too.`;
}
