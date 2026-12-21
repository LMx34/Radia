"use client";

import { useEffect, useRef, useState } from "react";
import { gifSize, gifUrls, type CommentGif } from "@/lib/gifs";

// The parts of GIF comments shared by Feed posts and the Midweek Mix (Lewis,
// 21 December 2026). GIFs load from GIPHY's servers, never telling GIPHY
// which Radia page they're on.

// A posted GIF, under the comment's words: at most 200px wide, in its own
// shape (so nothing jumps while it loads), playing, or a still frame with
// "reduce motion" on. Tapping it opens it bigger. If GIPHY has removed it,
// a small note takes its place.
export function CommentGifImage({ gif }: { gif: CommentGif }) {
  const [big, setBig] = useState(false);
  const [broken, setBroken] = useState(false);
  const { width, height } = gifSize(gif.width, gif.height);
  const urls = gifUrls(gif.id);
  const description = gif.title || "GIF";

  if (broken) {
    return (
      <p data-part="gif-unavailable" className="mt-1 text-xs text-text-muted italic">
        GIF unavailable
      </p>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setBig(true)}
        aria-label={`${description}, view bigger`}
        className="mt-1.5 block max-w-full overflow-hidden rounded-xl bg-surface-raised transition active:scale-[0.98] motion-reduce:transition-none"
        style={{ width, aspectRatio: `${width} / ${height}` }}
      >
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet={urls.still} />
          <img
            data-part="comment-gif"
            src={urls.animated}
            alt={description}
            width={width}
            height={height}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className="block h-auto w-full"
          />
        </picture>
      </button>
      {big && <GifViewer gif={gif} description={description} onClose={() => setBig(false)} />}
    </>
  );
}

// The GIF bigger, filling most of the screen and playing (you asked for it,
// so even with "reduce motion" on). A modal dialog, so it sits above the
// comments sheet. Tapping anywhere, ×, Esc or the back gesture closes it.
function GifViewer({ gif, description, onClose }: { gif: CommentGif; description: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      data-part="gif-viewer"
      aria-label={description}
      onClose={onClose}
      onClick={onClose}
      className="fixed inset-0 m-0 grid h-dvh max-h-none w-full max-w-none place-items-center border-0 bg-black/85 p-4 text-text backdrop:bg-black/60"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY's own GIF */}
      <img
        src={gifUrls(gif.id).large}
        alt={description}
        width={gif.width}
        height={gif.height}
        referrerPolicy="no-referrer"
        className="max-h-[80dvh] w-auto max-w-full rounded-2xl object-contain"
      />
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute top-[max(0.5rem,env(safe-area-inset-top))] right-2 grid size-11 place-items-center rounded-full text-xl text-text transition hover:bg-white/10"
      >
        ×
      </button>
    </dialog>
  );
}

// The "GIF" pill inside a comment box, beside Post: opens the GIF picker.
export function GifPill({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      data-part="gif-pill"
      onClick={onClick}
      disabled={disabled}
      aria-label="Add a GIF"
      aria-haspopup="dialog"
      className="relative shrink-0 self-center rounded-md border border-line-strong px-1.5 py-0.5 text-[0.6875rem] font-bold tracking-wide text-text-muted transition after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-[''] hover:border-lilac hover:text-lilac-hover active:scale-95 disabled:opacity-40"
    >
      GIF
    </button>
  );
}

// The GIF chosen for a comment that hasn't been posted yet, above the box,
// with × to take it off again.
export function AttachedGif({ gif, onRemove }: { gif: CommentGif; onRemove: () => void }) {
  const { width, height } = gifSize(gif.width, gif.height, 96);
  return (
    <div data-part="gif-attached" className="mb-2 flex items-start gap-1 pl-2">
      <span
        className="block overflow-hidden rounded-lg bg-surface-raised"
        style={{ width, aspectRatio: `${width} / ${height}`, maxHeight: 96 }}
      >
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet={gifUrls(gif.id).still} />
          <img
            src={gifUrls(gif.id).animated}
            alt={gif.title || "GIF"}
            width={width}
            height={height}
            referrerPolicy="no-referrer"
            className="block h-full w-full object-cover"
          />
        </picture>
      </span>
      <button
        type="button"
        aria-label="Remove GIF"
        onClick={onRemove}
        className="-mt-2 grid size-11 shrink-0 place-items-center rounded-full text-base text-text-muted transition hover:text-text"
      >
        ×
      </button>
    </div>
  );
}

// In the Feed's comment preview: a small "GIF" label instead of the picture.
export function GifLabel() {
  return (
    <span
      data-part="gif-label"
      className="ml-1 inline-block rounded border border-line-strong px-1 align-middle text-[0.625rem] leading-tight font-bold tracking-wide text-text-muted"
    >
      GIF
    </span>
  );
}
