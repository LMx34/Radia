"use client";

import { useState } from "react";
import { EMPTY_DRAFT, restoreDraft, threadOf, type CommentDraft } from "@/features/reactions/draft";
import type { Comment, Person } from "@/features/reactions/types";
import { useInstantComments, useOpenThreads } from "@/features/reactions/use-comments";
import type { RackComment } from "./load-rack";
import { postMixComment } from "./view-actions";

// The story's comment box, for focusing it.
export const COMMENT_BOX = "mix-comment";

// The comments on the story showing (`answerId`), out of every answer's
// (`all`), and its comment box. Each answer's box keeps its own words, so a
// draft (or a comment that couldn't be posted) stays with the answer it was
// written for and never follows you to another one.
export function useStoryComments(answerId: string, all: RackComment[], you: Person) {
  const { shown, post } = useInstantComments(all, you);
  const [drafts, setDrafts] = useState<Record<string, CommentDraft>>({});
  // The comments whose replies are showing ("View N replies").
  const threads = useOpenThreads();
  const draft = drafts[answerId] ?? EMPTY_DRAFT;

  function changeDraft(change: (draft: CommentDraft) => CommentDraft) {
    setDrafts((current) => ({ ...current, [answerId]: change(current[answerId] ?? EMPTY_DRAFT) }));
  }

  function postDraft() {
    changeDraft(() => EMPTY_DRAFT);
    // A reply opens its thread, so it shows straight away.
    if (draft.replyTo) threads.show(threadOf(draft.replyTo));
    post(draft, {
      place: (comment) => ({ ...comment, answerId }),
      save: (...sent) => postMixComment(answerId, ...sent),
      // Back in that answer's box, even if you've moved on.
      onFail: (error) => changeDraft((current) => restoreDraft(current, draft, error)),
    });
  }

  // Reply mode for this answer's box, ready to write in.
  function replyTo(comment: Comment) {
    changeDraft((current) => ({ ...current, replyTo: comment }));
    if (typeof document !== "undefined") document.getElementById(COMMENT_BOX)?.focus();
  }

  return {
    comments: shown.filter((comment) => comment.answerId === answerId),
    threads,
    draft,
    changeDraft,
    postDraft,
    replyTo,
  };
}
