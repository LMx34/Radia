"use client";

import { useActionState } from "react";
import {
  addComment,
  deleteComment,
  type CommentFormState,
} from "@/app/(app)/posts/actions";
import { FormError } from "@/components/form-parts";
import { MAX_COMMENT_LENGTH } from "@/lib/pick-rules";

// The "Add a comment…" box under a post.
export function CommentForm({ pickId }: { pickId: string }) {
  const [state, formAction, pending] = useActionState<CommentFormState, FormData>(addComment, {});

  return (
    <form action={formAction} className="mt-5">
      <input type="hidden" name="pickId" value={pickId} />
      <label htmlFor="comment-body" className="sr-only">
        Add a comment
      </label>
      <div className="flex items-end gap-2">
        <textarea
          id="comment-body"
          name="body"
          rows={1}
          required
          maxLength={MAX_COMMENT_LENGTH}
          defaultValue={state.values?.body}
          placeholder="Add a comment…"
          className="max-h-40 min-h-12 flex-1 resize-none rounded-2xl border border-lilac/25 bg-grape/60 px-4 py-3 text-base text-white outline-none transition field-sizing-content placeholder:text-mist/70 focus:border-lilac focus:ring-2 focus:ring-lilac/40"
        />
        <button
          type="submit"
          disabled={pending}
          className="h-12 shrink-0 rounded-full bg-lilac px-5 font-semibold text-night transition hover:bg-lilac-soft disabled:opacity-60"
        >
          {pending ? "…" : "Post"}
        </button>
      </div>
      <div className="mt-1 px-1">
        <FormError message={state.error} />
      </div>
    </form>
  );
}

// The little bin button next to a comment you're allowed to delete.
export function DeleteCommentButton({ commentId }: { commentId: string }) {
  return (
    <form
      action={deleteComment}
      onSubmit={(event) => {
        if (!window.confirm("Delete this comment?")) event.preventDefault();
      }}
    >
      <input type="hidden" name="commentId" value={commentId} />
      <button
        type="submit"
        aria-label="Delete comment"
        className="rounded-full p-1.5 text-mist transition hover:bg-lilac/10 hover:text-rose-300"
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
    </form>
  );
}
