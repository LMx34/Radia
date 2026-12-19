"use client";

import { useActionState, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { savePick, type PickFormState } from "@/features/pick/actions";
import { CAPS_LABEL } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { FormError, SubmitButton } from "@/components/form-parts";
import { bringSearchToTop, keepAboveKeyboard } from "@/lib/keyboard";
import { captionLength, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { Cover, SongLines, SongPreview, SongResults, SongSearchBox, SpotifyNeeded, Tick, useSongSearch } from "@/features/pick/search";
import type { ChosenFrom } from "@/features/spotify/listening";
import { SpotifyShelfView, useSpotifyShelf } from "@/features/spotify/shelf";
import type { SongSummary } from "@/lib/music/service";

export type CurrentPick = { track: SongSummary; caption: string };

// The song picker: search Spotify as you type, choose a song, add a caption,
// save. Choosing a song adds ?track=… to the address, so the phone's back
// gesture returns to the results.
export function SongPicker({
  revealLabel,
  currentPick,
}: {
  revealLabel: string;
  currentPick: CurrentPick | null;
}) {
  const searchParams = useSearchParams();
  const [chosen, setChosen] = useState<SongSummary | null>(null);
  // Kept here, so the search and its results are still there after the
  // confirm screen and Back.
  // Suggestions and playlists from their own Spotify, if they've connected it.
  // Typing leaves an open playlist, so clearing the box goes back to them.
  const shelf = useSpotifyShelf();
  const search = useSongSearch({ onQueryChange: shelf.close });
  const [chosenFrom, setChosenFrom] = useState<ChosenFrom>("search");

  function choose(track: SongSummary, from: ChosenFrom = "search") {
    setChosen(track);
    setChosenFrom(from);
    window.history.pushState(null, "", `?track=${encodeURIComponent(track.id)}`);
    window.scrollTo({ top: 0 });
  }

  if (chosen && searchParams.get("track") === chosen.id) {
    return (
      <ConfirmPick
        key={chosen.id}
        track={chosen}
        initialCaption={chosen.id === currentPick?.track.id ? currentPick.caption : ""}
        revealLabel={revealLabel}
        chosenFrom={chosenFrom}
      />
    );
  }

  return (
    <div>
      <p className="mt-1 text-sm text-balance text-text-muted">For the reveal on {revealLabel}.</p>

      {currentPick && (
        <section className="mt-5 rounded-[18px] border border-line bg-surface p-3.5">
          <p className={CAPS_LABEL}>Your pick so far</p>
          <div className="mt-3 flex items-center gap-3">
            <Cover src={currentPick.track.coverSmallUrl} size={56} className="size-14 rounded-[10px]" />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-1.5 font-semibold">
                <span className="truncate">{currentPick.track.title}</span>
                {currentPick.track.explicit && <ExplicitBadge />}
              </p>
              <p className="truncate text-sm text-text-muted">{currentPick.track.artists}</p>
            </div>
            <button
              type="button"
              onClick={() => choose(currentPick.track)}
              className="min-h-11 shrink-0 rounded-full border border-line-strong px-3.5 text-sm font-medium text-text transition hover:border-focus hover:bg-surface-raised"
            >
              {currentPick.caption ? "Edit caption" : "Add caption"}
            </button>
          </div>
          {currentPick.caption && (
            <p className="mt-3 text-sm break-words text-text-2">“{currentPick.caption}”</p>
          )}
        </section>
      )}

      <div className="mt-6">
        <SongSearchBox
          search={search}
          id="song-search"
          label={currentPick ? "Or choose a different song" : "Search Spotify"}
          autoFocus={!currentPick}
          onFocus={(event) => bringSearchToTop(event.currentTarget)}
        />
      </div>
      <SongResults search={search} onChoose={choose} previews />
      <SpotifyShelfView shelf={shelf} hidden={search.query.trim() !== ""} onChoose={choose} />
    </div>
  );
}

// The confirm screen: the chosen song, an optional caption and Save.
function ConfirmPick({
  track,
  initialCaption,
  revealLabel,
  chosenFrom,
}: {
  track: SongSummary;
  initialCaption: string;
  revealLabel: string;
  chosenFrom: ChosenFrom;
}) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(savePick, {});
  const [caption, setCaption] = useState(initialCaption);
  const saveRef = useRef<HTMLDivElement>(null);

  return (
    <div className="pt-1">
      <button
        type="button"
        onClick={() => window.history.back()}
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
        <input type="hidden" name="chosenFrom" value={chosenFrom} />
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
        {/* Not connected to Spotify: the song can't be looked up, so they're
            asked to connect rather than shown the error. */}
        {state.needsSpotify ? <SpotifyNeeded access="connect" /> : <FormError message={state.error} />}
        <div ref={saveRef} className={state.needsSpotify ? "hidden" : "flex flex-col"}>
          <SubmitButton pending={pending}>Save pick</SubmitButton>
        </div>
        <p className="mt-2 text-center text-xs text-balance text-text-muted">
          It’s revealed on {revealLabel}. You can change it until then.
        </p>
      </form>
    </div>
  );
}
