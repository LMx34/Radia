import { startTransition, useOptimistic, useState } from "react";
import { rememberGif } from "@/features/gifs/recent";
import type { CommentGif } from "@/lib/gifs";
import { threadOf, type CommentDraft } from "./draft";
import type { Comment, Person } from "./types";

const COULDNT_REACH = "We couldn’t post your comment. Please check your connection and try again.";

// What a comment is saved with, after whatever it's on: the words, then the
// ID of the comment replied to and the GIF, where there are any.
type Sent = [text: string, replyTo?: string, gif?: CommentGif];

function sentWith({ text, replyTo, gif }: CommentDraft): Sent {
  if (gif) return [text, replyTo?.id, gif];
  return replyTo ? [text, replyTo.id] : [text];
}

// Comments that change on screen at once and save in the background. If
// saving fails, a new comment goes again and a deleted one comes back, and
// `onFail` hears about it.
export function useInstantComments<C extends Comment>(comments: C[], you: Person) {
  const [shown, change] = useOptimistic(comments, (current: C[], next: { add: C } | { remove: string }) =>
    "add" in next ? [...current, next.add] : current.filter((comment) => comment.id !== next.remove),
  );

  // `place` adds whatever else this kind of comment has (such as which answer
  // it's on).
  function post(
    draft: CommentDraft,
    {
      place,
      save,
      onFail,
    }: {
      place: (comment: Comment) => C;
      save: (...sent: Sent) => Promise<{ error?: string }>;
      onFail: (error: string) => void;
    },
  ) {
    const pending = place({
      id: `pending-${Date.now()}`,
      authorId: you.id,
      name: you.name,
      photo: you.photo,
      body: draft.text.trim(),
      postedAt: Date.now(),
      parentId: draft.replyTo ? threadOf(draft.replyTo) : null,
      gif: draft.gif ?? null,
      pending: true,
    });
    startTransition(async () => {
      change({ add: pending });
      let error: string | undefined;
      try {
        ({ error } = await save(...sentWith(draft)));
      } catch {
        error = COULDNT_REACH;
      }
      if (error) onFail(error);
      // Recent is the GIFs you've posted, so only once it's saved.
      else if (draft.gif) rememberGif(draft.gif);
    });
  }

  function remove(id: string, { save, onFail }: { save: () => Promise<{ ok: boolean }>; onFail: () => void }) {
    startTransition(async () => {
      change({ remove: id });
      let ok = false;
      try {
        ({ ok } = await save());
      } catch {
        // Offline, say: it comes back.
      }
      if (!ok) onFail();
    });
  }

  return { shown, post, remove };
}

// Which original comments have their replies showing.
export type OpenThreads = {
  isOpen: (commentId: string) => boolean;
  show: (commentId: string) => void;
  toggle: (commentId: string) => void;
};

export function useOpenThreads(): OpenThreads {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return {
    isOpen: (id) => open.has(id),
    show: (id) => setOpen((current) => (current.has(id) ? current : new Set([...current, id]))),
    toggle: (id) =>
      setOpen((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
  };
}
