"use client";

// The Feed's pill encouraging notifications: as wide as a post and about as
// tall as a post's header row. Tapping it opens the setup (onOpen), and
// "Already done" confirms it for good (onConfirm). Two sibling buttons, so
// neither tap ever counts as the other. Just the look: FeedNotificationsPill
// (feed-pill-slot.tsx) decides when it shows and what the taps do.
// Stub for /feature notification-reconfirm: replaced by the implementation. (`notOn` does nothing for now.)
export function NotificationsPill({ onOpen, onConfirm, notOn }: { onOpen: () => void; onConfirm: () => void; notOn?: boolean }) {
  void notOn;
  return (
    <div
      data-part="notifications-pill"
      className="flex items-center gap-1 rounded-[18px] border border-line bg-surface py-1.5 pr-1.5 pl-1.5"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-2 text-left transition-colors hover:bg-surface-raised active:bg-surface-raised motion-reduce:transition-none"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-lilac-tint text-lilac">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[0.9375rem] leading-snug font-semibold">Never miss the reveal</span>
          <span className="truncate text-xs leading-snug text-text-muted">Turn on notifications</span>
        </span>
      </button>
      <button
        type="button"
        onClick={onConfirm}
        className="min-h-11 shrink-0 rounded-full px-3 text-xs font-semibold text-lilac transition-colors hover:bg-surface-raised active:bg-surface-raised motion-reduce:transition-none"
      >
        Already done
      </button>
    </div>
  );
}
