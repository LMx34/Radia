import { useState, type FormEvent } from "react";
import { AttachedGif, GifPill } from "@/features/gifs/comment-gif";
import { GifPicker } from "@/features/gifs/picker";
import { MAX_COMMENT_LENGTH } from "@/features/pick/rules";
import type { CommentGif } from "@/lib/gifs";
import { typedLimit } from "@/lib/text-length";
import type { CommentDraft } from "./draft";
import { ReplyingBar } from "./replies";

// How tall the box is with one line: 44px, or 40px in the mix's stories
// (whose Post button still has a 44px tap area).
const SIZES = {
  md: {
    field: "min-h-11 rounded-[22px]",
    text: "min-h-11 py-2.5",
    gif: "h-11",
    send: "size-11",
  },
  sm: {
    field: "min-h-10 rounded-[20px]",
    text: "min-h-10 py-[7px]",
    gif: "h-10",
    send: "relative size-10 after:absolute after:-inset-0.5 after:content-['']",
  },
};

// The box for writing a comment, growing as you write more, with the "GIF"
// pill, the "Replying to Sam ×" bar in reply mode, and why the last comment
// couldn't be posted. What's in it (`draft`) is kept by whoever shows it.
export function CommentBox({
  id,
  draft,
  size = "md",
  className,
  onText,
  onGif,
  onStopReplying,
  onPost,
}: {
  id: string; // the text box's
  draft: CommentDraft;
  size?: keyof typeof SIZES;
  className?: string;
  onText: (text: string) => void;
  onGif: (gif: CommentGif | null) => void;
  onStopReplying: () => void;
  onPost: () => void; // never with nothing in it
}) {
  const [picking, setPicking] = useState(false);
  const { text, gif, replyTo, error } = draft;
  const empty = text.trim() === "" && !gif;
  const sizes = SIZES[size];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!empty) onPost();
  }

  return (
    <>
      <form onSubmit={submit} data-comment-box className={className}>
        {replyTo && <ReplyingBar name={replyTo.name ?? "Someone"} onCancel={onStopReplying} />}
        <label htmlFor={id} className="sr-only">
          Add a comment
        </label>
        {gif && <AttachedGif gif={gif} onRemove={() => onGif(null)} />}
        <div className="flex items-end gap-2">
          <div
            className={`flex min-w-0 flex-1 items-end border border-line-strong bg-surface pr-3 transition focus-within:border-focus ${sizes.field}`}
          >
            <textarea
              id={id}
              name="body"
              rows={1}
              value={text}
              onChange={(event) => onText(event.target.value)}
              maxLength={typedLimit(MAX_COMMENT_LENGTH)}
              placeholder={replyTo ? "Add a reply…" : "Add a comment…"}
              className={`max-h-32 min-w-0 flex-1 resize-none bg-transparent pl-4 text-base text-text outline-none field-sizing-content placeholder:text-text-muted ${sizes.text}`}
            />
            <span className={`flex items-center pl-2 ${sizes.gif}`}>
              <GifPill onClick={() => setPicking(true)} />
            </span>
          </div>
          <button
            type="submit"
            disabled={empty}
            aria-label="Post comment"
            className={`grid shrink-0 place-items-center rounded-full bg-lilac text-on-lilac transition hover:bg-lilac-hover active:scale-95 disabled:opacity-40 ${sizes.send}`}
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
      {picking && <GifPicker onChoose={onGif} onClose={() => setPicking(false)} />}
    </>
  );
}
