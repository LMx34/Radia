"use client";

import { startTransition, useOptimistic, type FormEvent } from "react";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { REVEAL_SCHEDULE } from "@/config";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { describeAgo } from "@/features/reveal/weekly-time";
import { typedLimit } from "@/lib/text-length";
import type { RackComment } from "./load-rack";
import { postMixComment } from "./view-actions";

// Comments on the answer the player is showing, on the same screen: the list
// under the story, and the box pinned at the bottom of the pop-out. Posting
// shows your comment at once and saves it in the background; if it can't be
// saved, it goes again and your words return to that answer's box. Comments
// can't be deleted, and nobody is notified.

export type ShownComment = RackComment & { pending?: boolean };

type You = { id: string; name: string; photo: string | null };

// Every answer's comments (oldest first), with any you've just posted on top.
export function useMixComments(comments: RackComment[], you: You) {
  const [shown, add] = useOptimistic<ShownComment[], ShownComment>(comments, (current, next) => [...current, next]);

  function post(answerId: string, text: string, onFail: (error: string) => void) {
    const pending: ShownComment = {
      id: `pending-${Date.now()}`,
      answerId,
      authorId: you.id,
      name: you.name,
      photo: you.photo,
      body: text.trim(),
      postedAt: Date.now(),
      pending: true,
    };
    startTransition(async () => {
      add(pending);
      let error: string | undefined;
      try {
        ({ error } = await postMixComment(answerId, text));
      } catch {
        error = "We couldn’t post your comment. Please check your connection and try again.";
      }
      if (error) onFail(error);
    });
  }

  return { shown, post };
}

// The comments under the story, oldest first.
export function MixCommentList({ comments, now }: { comments: ShownComment[]; now: number }) {
  return (
    <section data-part="comments" className="border-t border-divider px-4 pt-3 pb-4">
      <h3 className={CAPS_LABEL}>{comments.length > 0 ? `Comments · ${comments.length}` : "Comments"}</h3>
      {comments.length === 0 ? (
        <p className="pt-2 text-sm text-text-muted">No comments yet. Start the conversation!</p>
      ) : (
        <ul data-comments className="flex flex-col gap-4 pt-3">
          {comments.map((comment) => (
            <li key={comment.id} data-comment className={`flex gap-3 ${comment.pending ? "opacity-60" : ""}`}>
              <Avatar name={comment.name ?? "?"} photo={comment.photo} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-semibold">{comment.name ?? "Someone"}</span>
                  <span className="text-text-muted">
                    {" · "}
                    {comment.pending
                      ? "posting…"
                      : describeAgo(comment.postedAt, Math.max(now, comment.postedAt), REVEAL_SCHEDULE.timeZone)}
                  </span>
                </p>
                <p className="mt-0.5 break-words whitespace-pre-line text-text-2">{comment.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// What's in an answer's comment box: your words so far, and why the last
// comment couldn't be posted, if it couldn't.
export type CommentDraft = { text: string; error: string | null };
export const EMPTY_DRAFT: CommentDraft = { text: "", error: null };

// The box for writing a comment, pinned at the bottom. Its words belong to
// one answer (the player keeps a draft for each), so they never follow you
// to another answer.
export function MixCommentBox({
  draft,
  onType,
  onPost,
}: {
  draft: CommentDraft;
  onType: (text: string) => void;
  onPost: (text: string) => void;
}) {
  const { text, error } = draft;
  const empty = text.trim() === "";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!empty) onPost(text);
  }

  return (
    <form onSubmit={submit} data-comment-box className="shrink-0 border-t border-divider px-4 pt-3 pb-3">
      <label htmlFor="mix-comment" className="sr-only">
        Add a comment
      </label>
      <div className="flex items-end gap-2">
        <textarea
          id="mix-comment"
          name="body"
          rows={1}
          value={text}
          onChange={(event) => onType(event.target.value)}
          maxLength={typedLimit(MAX_COMMENT_LENGTH)}
          placeholder="Add a comment…"
          className="max-h-32 min-h-11 flex-1 resize-none rounded-[22px] border border-line-strong bg-surface px-4 py-2.5 text-base text-text outline-none transition field-sizing-content placeholder:text-text-muted focus:border-focus"
        />
        <button
          type="submit"
          disabled={empty}
          aria-label="Post comment"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-lilac text-on-lilac transition hover:bg-lilac-hover active:scale-95 disabled:opacity-40"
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
  );
}
