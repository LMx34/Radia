import type { CommentGif } from "@/lib/gifs";
import type { Comment } from "./types";

// What's in a comment box: your words so far, the GIF chosen, the comment or
// reply it's answering (in reply mode), and why the last comment couldn't be
// posted, if it couldn't.
export type CommentDraft = { text: string; error: string | null; gif?: CommentGif | null; replyTo?: Comment | null };

export const EMPTY_DRAFT: CommentDraft = { text: "", error: null };

// The box after a comment couldn't be posted: what was sent goes back, with
// the reason, but never over something you've put there since.
export function restoreDraft(current: CommentDraft, sent: CommentDraft, error: string): CommentDraft {
  return {
    text: current.text || sent.text,
    gif: current.gif ?? sent.gif,
    replyTo: current.replyTo ?? sent.replyTo,
    error,
  };
}

// The original comment of the thread a reply to `comment` joins (replies are
// one level deep).
export function threadOf(comment: Comment): string {
  return comment.parentId ?? comment.id;
}
