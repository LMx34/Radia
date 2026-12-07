"use client";

import { useActionState, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { savePick, type PickFormState } from "@/features/pick/actions";
import { CAPS_LABEL } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { FormError, INPUT_CLASS, SubmitButton } from "@/components/form-parts";
import { bringSearchToTop, keepAboveKeyboard } from "@/lib/keyboard";
import { captionLength, MAX_CAPTION_LENGTH, MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import type { SongSummary } from "@/lib/music/service";
import { startTiming } from "@/features/analytics/timing-queue";

export type CurrentPick = { track: SongSummary; caption: string };

type Results = { term: string; tracks: SongSummary[]; error?: string };

// Wait this long after the last key press before searching.
const SEARCH_DELAY_MS = 300;
const SEARCH_FAILED = "Search isn’t working right now. Please try again.";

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
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, SongSummary[]>());

  // Cancel any waiting search when leaving the page.
  useEffect(() => {
    const pendingTimer = timer;
    const pendingRequest = request;
    return () => {
      clearTimeout(pendingTimer.current);
      pendingRequest.current?.abort();
    };
  }, []);

  function changeQuery(value: string) {
    setQuery(value);
    clearTimeout(timer.current);
    request.current?.abort();
    const term = value.trim();
    if (term.length >= MIN_SEARCH_LENGTH) {
      timer.current = setTimeout(() => void search(term), SEARCH_DELAY_MS);
    }
  }

  function searchNow(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    clearTimeout(timer.current);
    const term = query.trim();
    if (term.length >= MIN_SEARCH_LENGTH && results?.term !== term) {
      // Replaces a search still on its way, so only one is waited for (and timed).
      request.current?.abort();
      void search(term);
    }
    event.currentTarget.blur(); // hides the phone keyboard so the results show
  }

  async function search(term: string) {
    const key = term.toLowerCase();
    const cached = cache.current.get(key);
    if (cached) {
      setResults({ term, tracks: cached });
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    // How long people wait for results (for the admin centre). A search
    // replaced by newer typing isn't recorded.
    const finished = startTiming("song-search");
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as {
        tracks?: SongSummary[];
        error?: string;
      } | null;
      if (response.ok && body?.tracks) {
        cache.current.set(key, body.tracks);
        setResults({ term, tracks: body.tracks });
        if (!controller.signal.aborted) finished(true);
      } else {
        setResults({ term, tracks: [], error: body?.error ?? SEARCH_FAILED });
        if (!controller.signal.aborted) finished(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setResults({ term, tracks: [], error: SEARCH_FAILED });
        finished(false);
      }
    }
  }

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

  const term = query.trim();
  const ready = term.length >= MIN_SEARCH_LENGTH;
  const upToDate = ready && results?.term === term;
  const tracks = ready ? (results?.tracks ?? []) : [];
  const status = !term
    ? ""
    : !ready
      ? "Keep typing…"
      : !upToDate
        ? "Searching…"
        : results.error
          ? results.error
          : results.tracks.length === 0
            ? "No songs found. Try different words."
            : "";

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

      <label htmlFor="song-search" className={`mt-6 block ${CAPS_LABEL}`}>
        {currentPick ? "Or choose a different song" : "Search Spotify"}
      </label>
      <div className="relative mt-2">
        <SearchIcon />
        <input
          id="song-search"
          type="search"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={searchNow}
          onFocus={(event) => bringSearchToTop(event.currentTarget)}
          placeholder="Song or artist"
          autoFocus={!currentPick}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className={`${INPUT_CLASS} pr-12 pl-11 [&::-webkit-search-cancel-button]:hidden`}
        />
        {query && (
          <button
            type="button"
            onClick={() => changeQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-full text-xl text-text-muted transition hover:bg-surface-raised hover:text-text"
          >
            ×
          </button>
        )}
      </div>

      <p aria-live="polite" className="mt-3 min-h-5 px-1 text-sm text-text-muted">
        {status}
        {upToDate && tracks.length > 0 && (
          <span className="sr-only">
            {tracks.length} {tracks.length === 1 ? "song" : "songs"} found.
          </span>
        )}
      </p>

      {tracks.length > 0 && (
        <ul aria-busy={!upToDate} className={`flex flex-col transition-opacity ${upToDate ? "" : "opacity-50"}`}>
          {tracks.map((track) => (
            <li key={track.id}>
              <button
                type="button"
                onClick={() => choose(track)}
                className="flex min-h-16 w-full items-center gap-3 rounded-[14px] border border-transparent p-2 text-left transition hover:bg-surface active:border-line-strong active:bg-surface-raised"
              >
                <Cover src={track.coverSmallUrl} size={48} className="size-12 rounded-lg" />
                <SongLines track={track} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The confirm screen: the chosen song, an optional caption and Save.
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

      {/* The chosen song, as a selected row with a lilac tick. */}
      <div className="mt-3 flex items-center gap-3 rounded-[14px] border border-line-strong bg-surface-raised p-2">
        <Cover src={track.coverSmallUrl} size={48} alt={`Album cover for ${track.album}`} className="size-12 rounded-lg" />
        <SongLines track={track} heading />
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="ml-auto size-6 shrink-0 text-lilac"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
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
        <FormError message={state.error} />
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

// A song's title (with the "E" badge if it's explicit, as clean and explicit
// versions otherwise look the same), then "Artist · Album" (as in the search
// results). On the confirm step the title is the heading.
function SongLines({ track, heading = false }: { track: SongSummary; heading?: boolean }) {
  const Title = heading ? "h2" : "span";
  const Wrapper = heading ? "div" : "span"; // a span inside the result buttons
  return (
    <Wrapper className="min-w-0">
      <Title className="flex min-w-0 items-center gap-1.5 font-semibold">
        <span className="truncate">{track.title}</span>
        {track.explicit && <ExplicitBadge />}
      </Title>
      <span className="block truncate text-sm text-text-muted">
        {track.artists}
        {track.album && ` · ${track.album}`}
      </span>
    </Wrapper>
  );
}

// An album cover straight from Spotify's image server (already the right size),
// or a plain square if the song has no cover.
function Cover({
  src,
  size,
  alt = "",
  className,
}: {
  src: string | null;
  size: number;
  alt?: string;
  className: string;
}) {
  if (!src) return <span aria-hidden="true" className={`block shrink-0 bg-surface-raised ${className}`} />;
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      className={`shrink-0 bg-surface-raised object-cover ${className}`}
    />
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}
