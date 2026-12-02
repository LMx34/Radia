"use client";

import { useActionState, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { savePick, type PickFormState } from "@/features/pick/actions";
import { FormError, SubmitButton } from "@/components/form-parts";
import { bringSearchToTop, keepAboveKeyboard } from "@/lib/keyboard";
import { captionLength, MAX_CAPTION_LENGTH, MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import type { SongSummary } from "@/lib/music/service";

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
    if (term.length >= MIN_SEARCH_LENGTH && results?.term !== term) void search(term);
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
      } else {
        setResults({ term, tracks: [], error: body?.error ?? SEARCH_FAILED });
      }
    } catch {
      if (!controller.signal.aborted) setResults({ term, tracks: [], error: SEARCH_FAILED });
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
      <p className="mt-1 text-sm text-balance text-mist">For the reveal on {revealLabel}.</p>

      {currentPick && (
        <section className="mt-5 rounded-3xl border border-lilac/20 bg-plum/80 p-4">
          <p className="text-xs font-semibold tracking-wider text-mist uppercase">Your pick so far</p>
          <div className="mt-3 flex items-center gap-3">
            <Cover src={currentPick.track.coverSmallUrl} size={56} className="size-14 rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{currentPick.track.title}</p>
              <p className="truncate text-sm text-mist">{currentPick.track.artists}</p>
            </div>
            <button
              type="button"
              onClick={() => choose(currentPick.track)}
              className="shrink-0 rounded-full border border-lilac/40 px-3 py-1.5 text-sm font-semibold text-lilac transition hover:bg-lilac/10"
            >
              {currentPick.caption ? "Edit caption" : "Add caption"}
            </button>
          </div>
          {currentPick.caption && (
            <p className="mt-3 text-sm break-words text-lilac-soft">“{currentPick.caption}”</p>
          )}
        </section>
      )}

      <label htmlFor="song-search" className="mt-6 block text-sm font-medium text-lilac-soft">
        {currentPick ? "Or choose a different song" : "Find your song"}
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
          className="w-full rounded-full border border-lilac/25 bg-grape/60 py-3 pr-12 pl-11 text-base text-white outline-none transition placeholder:text-mist/70 focus:border-lilac focus:ring-2 focus:ring-lilac/40 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => changeQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-xl text-mist transition hover:bg-lilac/10 hover:text-white"
          >
            ×
          </button>
        )}
      </div>

      <p aria-live="polite" className="mt-3 min-h-5 px-1 text-sm text-mist">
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
                className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-grape/50 active:bg-grape/80"
              >
                <Cover src={track.coverSmallUrl} size={48} className="size-12 rounded-lg" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{track.title}</span>
                  <span className="block truncate text-sm text-mist">{track.artists}</span>
                </span>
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
        className="text-sm font-semibold text-lilac hover:underline"
      >
        ← Back to search
      </button>

      <div className="mt-5 flex flex-col items-center text-center">
        <Cover
          src={track.coverSmallUrl}
          size={240}
          alt={`Album cover for ${track.album}`}
          className="size-60 rounded-3xl shadow-2xl shadow-black/40"
        />
        <h2 className="mt-5 text-2xl font-semibold text-balance">{track.title}</h2>
        <p className="mt-1 text-mist">{track.artists}</p>
        <p className="text-sm text-mist/70">{track.album}</p>
        <a
          href={`https://open.spotify.com/track/${encodeURIComponent(track.id)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 text-sm font-semibold text-lilac hover:underline"
        >
          Listen on Spotify ↗
        </a>
      </div>

      <form action={formAction} className="mt-6 flex flex-col gap-2">
        <input type="hidden" name="trackId" value={track.id} />
        <label htmlFor="caption" className="text-sm font-medium text-lilac-soft">
          Caption <span className="font-normal text-mist">(optional)</span>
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
          className="resize-none rounded-2xl border border-lilac/25 bg-grape/60 px-4 py-3 text-base text-white outline-none transition placeholder:text-mist/70 focus:border-lilac focus:ring-2 focus:ring-lilac/40"
        />
        {/* Counted the way the server and database count (an emoji is one),
            so the browser's own maxLength, which counts emoji as two, isn't used. */}
        <p
          id="caption-count"
          className={`text-right text-xs ${captionLength(caption) > MAX_CAPTION_LENGTH ? "font-semibold text-rose-300" : "text-mist"}`}
        >
          {captionLength(caption)}/{MAX_CAPTION_LENGTH}
        </p>
        <FormError message={state.error} />
        <div ref={saveRef} className="flex flex-col">
          <SubmitButton pending={pending}>Save pick</SubmitButton>
        </div>
        <p className="mt-2 text-center text-xs text-balance text-mist">
          It’s revealed on {revealLabel}. You can change it until then.
        </p>
      </form>
    </div>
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
  if (!src) return <span aria-hidden="true" className={`block shrink-0 bg-grape ${className}`} />;
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      className={`shrink-0 bg-grape object-cover ${className}`}
    />
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist"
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
