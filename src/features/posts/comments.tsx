"use client";

import Link from "next/link";
import { CAPS_LABEL } from "@/components/buttons";
import {
  createContext,
  startTransition,
  useContext,
  useId,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { postComment, removeComment } from "@/features/posts/actions";
import { Avatar } from "@/components/avatar";
import { BottomSheet } from "@/components/bottom-sheet";
import { ConfirmSheet } from "@/components/confirm-sheet";
import type { Liker as Person } from "@/features/posts/likes";
import { REVEAL_SCHEDULE } from "@/config";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { typedLimit } from "@/lib/text-length";
import { describeAgo } from "@/features/reveal/weekly-time";
import { RepliesList, ReplyButton, ReplyingBar, ViewRepliesButton } from "@/components/comment-replies";
import { threadComments } from "@/lib/comment-threads";
import type { CommentGif } from "@/lib/gifs";
import { AttachedGif, CommentGifImage, GifLabel, GifPill } from "@/features/gifs/comment-gif";
import { GifPicker } from "@/features/gifs/picker";
import { rememberGif } from "@/features/gifs/recent";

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

export type PostComment = {
  id: string;
  authorId: string;
  name: string | null; // null: someone whose profile you can't see
  photo: string | null;
  body: string;
  postedAt: number;
  parentId: string | null; // the original comment it replies to (null for an original comment)
  gif: CommentGif | null; // its GIF, if it has one
  pending?: boolean; // still being saved
};

type Change = { add: PostComment } | { remove: string };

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
  openThreads: ReadonlySet<string>; // original comments whose replies are showing
  toggleThread: (commentId: string) => void;
  open: (withKeyboard: boolean) => void;
  close: () => void;
  post: (text: string, gif: CommentGif | null, onFail: (error: string) => void) => void;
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
  const [shown, change] = useOptimistic(comments, (current: PostComment[], next: Change) =>
    "add" in next ? [...current, next.add] : current.filter((comment) => comment.id !== next.remove),
  );
  const [sheet, setSheet] = useState<"read" | "write" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PostComment | null>(null); // asking "Delete this comment?"
  const [replying, setReplying] = useState<PostComment | null>(null);
  const [openThreads, setOpenThreads] = useState<ReadonlySet<string>>(new Set());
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

  // Reply mode, with the box ready to write in.
  function replyTo(comment: PostComment) {
    setReplying(comment);
    if (inline || sheet) {
      if (typeof document !== "undefined") document.getElementById(boxId)?.focus();
    } else {
      open(true);
    }
  }

  function post(text: string, gif: CommentGif | null, onFail: (error: string) => void) {
    const target = replying;
    const parentId = target ? (target.parentId ?? target.id) : null;
    const pending: PostComment = {
      id: `pending-${Date.now()}`,
      authorId: you.id,
      name: you.name,
      photo: you.photo,
      body: text.trim(),
      postedAt: Date.now(),
      parentId,
      gif,
      pending: true,
    };
    setNote(null);
    setReplying(null);
    if (parentId) showThread(parentId);
    startTransition(async () => {
      change({ add: pending });
      let error: string | undefined;
      try {
        ({ error } = gif
          ? await postComment(pickId, text, target?.id, gif)
          : target
            ? await postComment(pickId, text, target.id)
            : await postComment(pickId, text));
      } catch {
        error = "We couldn’t post your comment. Please check your connection and try again.";
      }
      if (error) {
        // Back to replying, with your words (onFail) and the note.
        if (target) setReplying(target);
        onFail(error);
      } else if (gif) {
        // Recent is the GIFs you've posted, so only once it's saved.
        rememberGif(gif);
      }
    });
  }

  function remove(comment: PostComment) {
    setNote(null);
    startTransition(async () => {
      change({ remove: comment.id });
      let ok = false;
      try {
        ({ ok } = await removeComment(comment.id));
      } catch {
        // Offline, say: it comes back.
      }
      if (!ok) setNote("We couldn’t delete that comment. Please try again.");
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
        openThreads,
        toggleThread,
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
          footer={canComment ? <CommentBox /> : undefined}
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
          <span className="font-semibold text-lilac">{comment.name ?? "Someone"}</span>{" "}
          {comment.body.replace(/\s+/g, " ")}
          {comment.gif && <GifLabel />}
        </span>
      ))}
      {all.length > latest.length && <span className="block text-text-muted">View all {all.length} comments</span>}
      {all.length === 0 && <span className="block text-text-muted/80">Add a comment…</span>}
    </button>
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
          <CommentBox />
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
        <ul ref={listRef} data-comments className="flex flex-col gap-4 py-3">
          {threadComments(comments.comments).map(({ comment, replies }) => {
            const open = comments.openThreads.has(comment.id);
            return (
              <li key={comment.id} data-thread>
                <CommentItem comment={comment} />
                {replies.length > 0 && (
                  <div className="pl-11">
                    <ViewRepliesButton count={replies.length} open={open} onToggle={() => comments.toggleThread(comment.id)} />
                    {open && (
                      <RepliesList to={comment.name ?? "Someone"}>
                        {replies.map((reply) => (
                          <CommentItem key={reply.id} comment={reply} />
                        ))}
                      </RepliesList>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function CommentItem({ comment }: { comment: PostComment }) {
  const comments = useContext(CommentsContext);
  if (!comments) return null;
  const name = comment.name ?? "Someone";
  const profile = comment.name === null ? null : `/people/${comment.authorId}`;
  const canDelete = !comment.pending && (comment.authorId === comments.you.id || comments.isYourPick);
  return (
    <div data-comment className={`flex gap-3 ${comment.pending ? "opacity-60" : ""}`}>
      {profile ? (
        <Link href={profile} onClick={comments.close} tabIndex={-1} aria-hidden="true" className="shrink-0">
          <Avatar name={name} photo={comment.photo} size="sm" />
        </Link>
      ) : (
        <Avatar name="?" photo={null} size="sm" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          {profile ? (
            <Link href={profile} onClick={comments.close} className="font-semibold hover:text-lilac-hover">
              {name}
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
                {describeAgo(comment.postedAt, Math.max(comments.now, comment.postedAt), REVEAL_SCHEDULE.timeZone)}
              </time>
            )}
          </span>
        </p>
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

// The box for writing a comment. It clears as soon as you post (the comment
// appears straight away); if saving fails, your words come back with a note.
function CommentBox() {
  const comments = useContext(CommentsContext);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [gif, setGif] = useState<CommentGif | null>(null);
  const [picking, setPicking] = useState(false);
  if (!comments) return null;
  const empty = text.trim() === "" && !gif;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (empty || !comments) return;
    const body = text;
    const sent = gif;
    setText("");
    setGif(null);
    setError(null);
    comments.post(body, sent, (message) => {
      // Back in the box: your words and your GIF.
      setText((current) => current || body);
      if (sent) setGif((current) => current ?? sent);
      setError(message);
    });
  }

  return (
    <>
      <form onSubmit={submit} data-comment-box>
        {comments.replying && (
          <ReplyingBar name={comments.replying.name ?? "Someone"} onCancel={comments.stopReplying} />
        )}
        <label htmlFor={comments.boxId} className="sr-only">
          Add a comment
        </label>
        {gif && <AttachedGif gif={gif} onRemove={() => setGif(null)} />}
        <div className="flex items-end gap-2">
          <div className="flex min-h-11 min-w-0 flex-1 items-end rounded-[22px] border border-line-strong bg-surface pr-3 transition focus-within:border-focus">
            <textarea
              id={comments.boxId}
              name="body"
              rows={1}
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={typedLimit(MAX_COMMENT_LENGTH)}
              placeholder={comments.replying ? "Add a reply…" : "Add a comment…"}
              className="max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 pl-4 text-base text-text outline-none field-sizing-content placeholder:text-text-muted"
            />
            <span className="flex h-11 items-center pl-2">
              <GifPill onClick={() => setPicking(true)} />
            </span>
          </div>
          <button
            type="submit"
            disabled={empty}
            aria-label="Post comment"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-lilac text-on-lilac transition hover:bg-lilac-hover active:scale-95 disabled:opacity-40"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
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
      {picking && <GifPicker onChoose={setGif} onClose={() => setPicking(false)} />}
    </>
  );
}

// What "Delete this comment?" adds for a comment with replies.
function repliesNote(count: number): string | undefined {
  if (count === 0) return undefined;
  return count === 1 ? "Its reply will be deleted too." : `Its ${count} replies will be deleted too.`;
}
