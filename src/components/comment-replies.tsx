import type { ReactNode } from "react";

// The parts of replies to comments shared by Feed posts and the Midweek Mix
// (Lewis, 20 December 2026): Instagram's look, with no @mentions, just a
// step arrow and an indent. Each comment has a small "Reply"; a comment with
// replies has "View N replies", which shows them (indented, each with ↳)
// and becomes "Hide replies"; and while you're replying, a bar above the box
// says "Replying to Sam" with a × to cancel.

// "Reply", small and muted. Its tap area reaches 44px tall without making
// its line any taller.
export function ReplyButton({ onReply }: { onReply: () => void }) {
  return (
    <button
      type="button"
      data-part="reply"
      onClick={onReply}
      className="relative rounded-full text-xs font-semibold text-text-muted transition after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
    >
      Reply
    </button>
  );
}

// "— View 2 replies" / "— Hide replies", under a comment that has replies.
// Positioned, so it sits above the tap area of the "Reply" just over it.
export function ViewRepliesButton({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      data-part="view-replies"
      aria-expanded={open}
      onClick={onToggle}
      className="relative flex min-h-11 items-center gap-2 text-xs font-semibold text-text-muted transition hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
    >
      <span aria-hidden="true" className="h-px w-6 bg-line-strong" />
      {open ? "Hide replies" : `View ${count} ${count === 1 ? "reply" : "replies"}`}
    </button>
  );
}

// A comment's replies, indented under it. Each starts with a step arrow
// (decorative) and tells screen readers whose comment it answers.
export function RepliesList({ to, children }: { to: string; children: ReactNode[] }) {
  return (
    <ul data-part="replies" className="mt-1 flex flex-col gap-3 pl-6">
      {children.map((child, index) => (
        <li key={index} className="flex gap-1.5">
          <span aria-hidden="true" className="shrink-0 pt-1 text-sm leading-none text-text-muted">
            ↳
          </span>
          <span className="sr-only">Reply to {to}: </span>
          <div className="min-w-0 flex-1">{child}</div>
        </li>
      ))}
    </ul>
  );
}

// Above the comment box while replying: "Replying to Sam", and × to stop
// (keeping whatever's been typed).
export function ReplyingBar({ name, onCancel }: { name: string; onCancel: () => void }) {
  return (
    <div data-part="replying-to" className="-mb-1 flex items-center justify-between gap-2 pl-4 text-xs text-text-muted">
      <p className="min-w-0 truncate">
        Replying to <span className="font-semibold text-text-2">{name}</span>
      </p>
      <button
        type="button"
        aria-label="Stop replying"
        onClick={onCancel}
        className="grid size-11 shrink-0 place-items-center rounded-full text-base text-text-muted transition hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
      >
        ×
      </button>
    </div>
  );
}
