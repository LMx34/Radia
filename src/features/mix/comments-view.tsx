"use client";

import {
  startTransition,
  useId,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { REVEAL_SCHEDULE } from "@/config";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import { Cover } from "@/features/pick/search";
import { describeAgo } from "@/features/reveal/weekly-time";
import { typedLimit } from "@/lib/text-length";
import type { RackComment } from "./load-rack";
import type { RackAnswer } from "./rack";
import { postMixComment } from "./view-actions";

type Shown = RackComment & { pending?: boolean };

// The comments on one answer, inside the pop-out (they replace the player;
// a back arrow returns to it). Oldest first, scrolled to the newest, with the
// box pinned at the bottom. Posting shows your comment at once and saves it
// in the background; if it can't be saved, it goes again and your words
// return to the box. Comments can't be deleted, and nobody is notified.
export function CommentsView({
  answer,
  comments,
  you,
  now,
  onBack,
}: {
  answer: RackAnswer;
  comments: RackComment[]; // this answer's, oldest first
  you: { id: string; name: string; photo: string | null };
  now: number;
  onBack: () => void;
}) {
  const [shown, add] = useOptimistic<Shown[], Shown>(comments, (current, next) => [...current, next]);
  const boxId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  // Start at the newest, and follow any you add.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [shown.length]);

  function post(text: string, onFail: (error: string) => void) {
    const pending: Shown = {
      id: `pending-${Date.now()}`,
      answerId: answer.id,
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
        ({ error } = await postMixComment(answer.id, text));
      } catch {
        error = "We couldn’t post your comment. Please check your connection and try again.";
      }
      if (error) onFail(error);
    });
  }

  return (
    <div data-part="comments" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-2 pt-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to the answer"
          className="grid size-11 place-items-center rounded-full text-text transition hover:bg-surface-raised active:scale-90"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[22px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h3 className={CAPS_LABEL}>Comments</h3>
      </div>

      <div className="mx-4 mt-1 flex shrink-0 items-center gap-3 rounded-[14px] border border-line bg-surface-raised p-2">
        <Cover src={answer.albumArt} size={40} className="size-10 rounded-[8px]" />
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
            <span className="truncate">{answer.title}</span>
            {answer.explicit && <ExplicitBadge />}
          </p>
          <p className="truncate text-xs text-text-muted">{answer.artist}</p>
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {shown.length === 0 ? (
          <p className="py-4 text-sm text-text-muted">No comments yet. Start the conversation!</p>
        ) : (
          <ul data-comments className="flex flex-col gap-4">
            {shown.map((comment) => (
              <li key={comment.id} data-comment className={`flex gap-3 ${comment.pending ? "opacity-60" : ""}`}>
                <Avatar name={comment.name ?? "?"} photo={comment.photo} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="font-semibold">{comment.name ?? "Someone"}</span>
                    <span className="text-text-muted">
                      {" · "}
                      {comment.pending ? "posting…" : describeAgo(comment.postedAt, Math.max(now, comment.postedAt), REVEAL_SCHEDULE.timeZone)}
                    </span>
                  </p>
                  <p className="mt-0.5 break-words whitespace-pre-line text-text-2">{comment.body}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-divider px-4 pt-3 pb-3">
        <CommentBox boxId={boxId} onPost={post} />
      </div>
    </div>
  );
}

// The box for writing a comment. It clears as soon as you post; if saving
// fails, your words come back with a note.
function CommentBox({ boxId, onPost }: { boxId: string; onPost: (text: string, onFail: (error: string) => void) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const empty = text.trim() === "";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (empty) return;
    const body = text;
    setText("");
    setError(null);
    onPost(body, (message) => {
      setText((current) => current || body);
      setError(message);
    });
  }

  return (
    <form onSubmit={submit} data-comment-box>
      <label htmlFor={boxId} className="sr-only">
        Add a comment
      </label>
      <div className="flex items-end gap-2">
        <textarea
          id={boxId}
          name="body"
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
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
