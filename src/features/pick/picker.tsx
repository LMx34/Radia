"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { savePick, type PickFormState } from "@/features/pick/actions";
import { CAPS_LABEL } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { bringSearchToTop } from "@/lib/keyboard";
import { ConfirmSong } from "@/features/pick/confirm";
import { Cover, SongResults, SongSearchBox, useSongSearch } from "@/features/pick/search";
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
  const search = useSongSearch();

  function choose(track: SongSummary) {
    setChosen(track);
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
    </div>
  );
}

// The confirm screen, saving with savePick (which then goes Home).
function ConfirmPick({
  track,
  initialCaption,
  revealLabel,
}: {
  track: SongSummary;
  initialCaption: string;
  revealLabel: string;
}) {
  const [state, formAction, pending] = useActionState<PickFormState, FormData>(savePick, {});
  return (
    <ConfirmSong
      track={track}
      initialCaption={initialCaption}
      revealLabel={revealLabel}
      error={state.error}
      pending={pending}
      formAction={formAction}
      onBack={() => window.history.back()}
    />
  );
}
