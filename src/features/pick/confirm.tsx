"use client";

import { useRef, useState } from "react";
import { FormError, SubmitButton } from "@/components/form-parts";
import { captionLength, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { Cover, SongLines, SongPreview, Tick } from "@/features/pick/search";
import { keepAboveKeyboard } from "@/lib/keyboard";
import type { SongSummary } from "@/lib/music/service";

// The confirm screen: the chosen song, an optional caption and Save. Shared
// by the song picker and the first pick at the end of onboarding, which each
// save in their own way (`formAction`) and go back in their own way.
export function ConfirmSong({
  track,
  initialCaption = "",
  revealLabel,
  error,
  pending,
  formAction,
  onBack,
}: {
  track: SongSummary;
  initialCaption?: string;
  revealLabel: string;
  error?: string;
  pending: boolean;
  formAction: (formData: FormData) => void;
  onBack: () => void;
}) {
  const [caption, setCaption] = useState(initialCaption);
  const saveRef = useRef<HTMLDivElement>(null);

  return (
    <div className="pt-1">
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 text-sm font-semibold text-lilac hover:underline"
      >
        ← Back to search
      </button>

      {/* The chosen song, as a selected row with its preview and a lilac tick. */}
      <div className="mt-3 flex items-center gap-3 rounded-[14px] border border-line-strong bg-surface-raised p-2">
        <Cover src={track.coverSmallUrl} size={48} alt={`Album cover for ${track.album}`} className="size-12 rounded-lg" />
        <SongLines track={track} heading />
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <SongPreview track={track} />
          <Tick />
        </span>
      </div>
      <a
        href={`https://open.spotify.com/track/${encodeURIComponent(track.id)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex min-h-11 items-center px-1 text-sm font-semibold text-lilac hover:underline"
      >
        Listen on Spotify ↗
      </a>

      {/* The caption and Save, on a panel styled like a bottom sheet. */}
      <form
        action={formAction}
        className="-mx-4 mt-4 flex flex-col gap-2 rounded-t-[24px] border-t border-line bg-surface px-4 pt-2.5 pb-6"
      >
        <span aria-hidden="true" className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-line-strong" />
        <input type="hidden" name="trackId" value={track.id} />
        <label htmlFor="caption" className="text-sm font-medium text-text-2">
          Caption <span className="font-normal text-text-muted">(optional)</span>
        </label>
        <textarea
          id="caption"
          name="caption"
          rows={3}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          // On a phone, keep "Save pick" in view above the keyboard.
          onFocus={() => keepAboveKeyboard(saveRef.current)}
          placeholder="Why this song?"
          aria-describedby="caption-count"
          className="resize-none rounded-[14px] border border-line-strong bg-surface px-4 py-3 text-base text-text outline-none transition placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-lilac/20"
        />
        {/* Counted the way the server and database count (an emoji is one),
            so the browser's own maxLength, which counts emoji as two, isn't used. */}
        <p
          id="caption-count"
          className={`text-right text-xs ${captionLength(caption) > MAX_CAPTION_LENGTH ? "font-semibold text-rose-tint-text" : "text-text-muted"}`}
        >
          {captionLength(caption)} / {MAX_CAPTION_LENGTH}
        </p>
        <FormError message={error} />
        <div ref={saveRef} className="flex flex-col">
          <SubmitButton pending={pending}>Save pick</SubmitButton>
        </div>
        <p className="mt-2 text-center text-xs text-balance text-text-muted">
          It’s revealed on {revealLabel}. You can change it until then.
        </p>
      </form>
    </div>
  );
}
