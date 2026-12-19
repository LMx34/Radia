"use client";

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import Image from "next/image";
import { CAPS_LABEL, PRIMARY_BUTTON } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { INPUT_CLASS } from "@/components/form-parts";
import { startTiming } from "@/features/analytics/timing-queue";
import { PreviewButton, songPreviewSources } from "@/features/pick/preview-button";
import { MIN_SEARCH_LENGTH } from "@/features/pick/rules";
import { songSearchAccess, type SongSearchAccess } from "@/features/pick/search-access";
import { mySpotifyStatusOnce } from "@/features/spotify/connect-sheet";
import type { SpotifyStatus } from "@/features/spotify/actions";
import type { SongSummary } from "@/lib/music/service";

// Searching Spotify for a song, shared by the song picker and the Midweek
// Mix: the search box (searching as you type, from 2 letters, after a short
// pause), what it's doing ("Keep typing…", "Searching…", no songs, search
// not working), and the results (cover, title with the "E" badge, "Artist ·
// Album").
//
// The search's state lives in useSongSearch(), which the page keeps, so it
// survives the box being hidden (the picker's confirm screen, then Back).
//
// Songs are only ever looked up with the person's own Spotify connection, so
// someone not connected sees a "Connect Spotify" view in place of the box,
// and with the feature switched off, "Song search isn't available right now."
// (songSearchAccess). A 403 with needsSpotify from /api/search switches to
// the connect view too.

type Results = { term: string; tracks: SongSummary[]; error?: string };

// Wait this long after the last key press before searching.
const SEARCH_DELAY_MS = 300;
const SEARCH_FAILED = "Search isn’t working right now. Please try again.";

export type SongSearch = {
  query: string;
  changeQuery: (value: string) => void;
  searchNow: (event: KeyboardEvent<HTMLInputElement>) => void;
  tracks: SongSummary[];
  upToDate: boolean;
  status: string;
  // What to show in place of the box (songSearchAccess); missing means the box.
  access?: SongSearchAccess;
};

// `onQueryChange` runs whenever what's typed changes (the Midweek Mix
// clears its selected song then).
export function useSongSearch({ onQueryChange }: { onQueryChange?: () => void } = {}): SongSearch {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, SongSummary[]>());
  // Their Spotify status (null until read, or if it couldn't be), and whether
  // the server has said they need to connect.
  const [spotify, setSpotify] = useState<SpotifyStatus | null>(null);
  const [needsSpotify, setNeedsSpotify] = useState(false);

  useEffect(() => {
    let live = true;
    void mySpotifyStatusOnce().then((status) => {
      if (live) setSpotify(status);
    });
    return () => {
      live = false;
    };
  }, []);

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
    onQueryChange?.();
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
        needsSpotify?: boolean;
      } | null;
      if (response.status === 403 && body?.needsSpotify) {
        setNeedsSpotify(true);
        setResults(null);
        if (!controller.signal.aborted) finished(false);
      } else if (response.ok && body?.tracks) {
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

  const allowed = songSearchAccess(spotify);
  const access: SongSearchAccess = needsSpotify && allowed === "search" ? "connect" : allowed;

  return { query, changeQuery, searchNow, tracks: access === "search" ? tracks : [], upToDate, status, access };
}

// In place of the search box when songs can't be looked up: a line and a
// "Connect Spotify" button (it leaves Radia for Spotify's own page and comes
// back here), or, with the feature switched off, a line saying so.
export function SpotifyNeeded({ access }: { access: Exclude<SongSearchAccess, "search"> }) {
  if (access === "unavailable") {
    return (
      <p data-song-search-unavailable className="mt-2 rounded-[18px] border border-line bg-surface p-4 text-center text-sm text-text-muted">
        Song search isn’t available right now.
      </p>
    );
  }
  const here = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;
  return (
    <div data-song-search-connect className="mt-2 rounded-[18px] border border-line bg-surface p-4 text-center">
      <p className="text-sm text-balance text-text-muted">Connect your Spotify to search for songs.</p>
      {/* A plain link: it leaves Radia for Spotify's own page. */}
      <a href={`/api/spotify/connect?next=${encodeURIComponent(here)}`} className={`mt-4 ${PRIMARY_BUTTON}`}>
        Connect Spotify
      </a>
    </div>
  );
}

// The labelled search box, its clear button, and the line saying what the
// search is doing (read out to screen readers). `quiet` (the Midweek Mix on
// a phone, where room above the keyboard is short): while results are
// showing (dimmed when new ones are on their way), the line is only read
// out, and a small gap takes its place, so they sit right under the box.
export function SongSearchBox({
  search,
  id,
  label,
  autoFocus = false,
  quiet = false,
  onFocus,
  onBlur,
  needsSpotify = false,
}: {
  search: SongSearch;
  id: string;
  label: string;
  autoFocus?: boolean;
  quiet?: boolean;
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  // A save answered needsSpotify: show the connect view.
  needsSpotify?: boolean;
}) {
  const { query, changeQuery, searchNow, tracks, upToDate, status, access = "search" } = search;
  const lineHidden = quiet && tracks.length > 0;
  const shown: SongSearchAccess = needsSpotify && access === "search" ? "connect" : access;
  if (shown !== "search") {
    return (
      <>
        <p className={`block ${CAPS_LABEL}`}>{label}</p>
        <SpotifyNeeded access={shown} />
      </>
    );
  }
  return (
    <>
      <label htmlFor={id} className={`block ${CAPS_LABEL}`}>
        {label}
      </label>
      <div className="relative mt-2">
        <SearchIcon />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={searchNow}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder="Song or artist"
          autoFocus={autoFocus}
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

      <p aria-live="polite" className={lineHidden ? "sr-only" : "mt-3 min-h-5 px-1 text-sm text-text-muted"}>
        {status}
        {upToDate && tracks.length > 0 && (
          <span className="sr-only">
            {tracks.length} {tracks.length === 1 ? "song" : "songs"} found.
          </span>
        )}
      </p>
      {lineHidden && <div aria-hidden="true" className="h-2" />}
    </>
  );
}

// The results. With `selectedId` (the Midweek Mix), tapping one selects it:
// it's highlighted with a lilac border and tick, and screen readers hear it
// as pressed. Without it (the picker), tapping one chooses it straight away.
// With `previews` (the picker), each has a play button beside it for its
// 30-second preview, so you can listen before choosing.
export function SongResults({
  search,
  onChoose,
  selectedId,
  previews = false,
}: {
  search: SongSearch;
  onChoose: (track: SongSummary) => void;
  selectedId?: string | null;
  previews?: boolean;
}) {
  const { tracks, upToDate } = search;
  if (tracks.length === 0) return null;
  const selecting = selectedId !== undefined;
  return (
    <ul aria-busy={!upToDate} className={`flex flex-col transition-opacity ${upToDate ? "" : "opacity-50"}`}>
      {tracks.map((track) => {
        const selected = selecting && track.id === selectedId;
        return (
          <li key={track.id} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChoose(track)}
              aria-pressed={selecting ? selected : undefined}
              className={`flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-[14px] border p-2 text-left transition ${
                selected
                  ? "border-lilac bg-surface-raised"
                  : "border-transparent hover:bg-surface active:border-line-strong active:bg-surface-raised"
              }`}
            >
              <Cover src={track.coverSmallUrl} size={48} className="size-12 rounded-lg" />
              <SongLines track={track} />
              {selected && <Tick />}
            </button>
            {previews && <SongPreview track={track} className="mr-1" />}
          </li>
        );
      })}
    </ul>
  );
}

// A song's title (with the "E" badge if it's explicit, as clean and explicit
// versions otherwise look the same), then "Artist · Album" (as in the search
// results). On the confirm step the title is the heading.
export function SongLines({ track, heading = false }: { track: SongSummary; heading?: boolean }) {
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

// A song's preview button (looked up when it's tapped, as search results
// have no previews of their own).
export function SongPreview({ track, className }: { track: SongSummary; className?: string }) {
  return (
    <PreviewButton
      sources={songPreviewSources(track.id)}
      song={`${track.title} by ${track.artists}`}
      size="sm"
      className={className}
    />
  );
}

// An album cover straight from Spotify's image server (already the right size),
// or a plain square if the song has no cover.
export function Cover({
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

// The lilac tick on a selected song.
export function Tick() {
  return (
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
