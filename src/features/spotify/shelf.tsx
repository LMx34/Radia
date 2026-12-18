"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CAPS_LABEL, SECONDARY_BUTTON } from "@/components/buttons";
import { Cover, SongLines, Tick } from "@/features/pick/search";
import { playCountLabel, type ChosenFrom, type Suggestion } from "@/features/spotify/listening";
import type { PlaylistSummary } from "@/features/spotify/listening-server";
import { PLAYLIST_FAILED, PLAYLISTS_FAILED } from "@/features/spotify/listening-routes";
import type { SongSummary } from "@/lib/music/service";

// The empty song search for someone connected to Spotify (the song picker and
// the Midweek Mix): their most played songs of the last 7 days, with play
// counts, then their playlists, which open here to choose a song from. It
// shows only while the search box is empty; the page keeps its state
// (useSpotifyShelf), so it comes back as it was, without loading again,
// when the box is cleared or after the picker's confirm screen.
//
// Not connected (or the feature off), the routes answer 404 and nothing
// shows: the search looks as it always has.

type Playlists =
  | { state: "loading" }
  | { state: "hidden" }
  | { state: "reconnect" }
  | { state: "failed" }
  | { state: "ok"; playlists: PlaylistSummary[]; next: number | null; loadingMore: boolean; moreFailed: boolean };

type OpenPlaylist = {
  id: string;
  name: string;
  state: "loading" | "ok" | "not-found" | "failed";
  message?: string;
  songs: SongSummary[];
  next: number | null;
  loadingMore: boolean;
};

export type SpotifyShelf = ReturnType<typeof useSpotifyShelf>;

export function useSpotifyShelf() {
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [playlists, setPlaylists] = useState<Playlists>({ state: "loading" });
  const [open, setOpen] = useState<OpenPlaylist | null>(null);
  const openRequest = useRef<AbortController | null>(null);

  // Sets state only once Spotify's answer is in: the first load runs in an
  // effect. Showing "Loading…" for more, or a retry, is up to the caller.
  const loadPlaylists = useCallback(async (offset: number, signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/spotify/playlists?offset=${offset}`, { signal });
      const body = (await response.json().catch(() => null)) as { playlists?: PlaylistSummary[]; next?: number | null } | null;
      if (response.status === 404 || response.status === 401) return setPlaylists({ state: "hidden" });
      if (response.status === 403) return setPlaylists({ state: "reconnect" });
      if (!response.ok || !body?.playlists) throw new Error("Playlists failed");
      const page = body.playlists;
      setPlaylists((current) =>
        offset > 0 && current.state === "ok"
          ? { ...current, playlists: [...current.playlists, ...page], next: body.next ?? null, loadingMore: false }
          : { state: "ok", playlists: page, next: body.next ?? null, loadingMore: false, moreFailed: false },
      );
    } catch {
      if (signal?.aborted) return;
      setPlaylists((current) =>
        offset > 0 && current.state === "ok" ? { ...current, loadingMore: false, moreFailed: true } : { state: "failed" },
      );
    }
  }, []);

  // Loaded once, when the search page opens.
  useEffect(() => {
    const controller = new AbortController();
    const loadSuggestions = async () => {
      try {
        const response = await fetch("/api/spotify/suggestions", { signal: controller.signal });
        const body = (await response.json().catch(() => null)) as { suggestions?: Suggestion[] } | null;
        setSuggestions(response.ok && body?.suggestions ? body.suggestions : []);
      } catch {
        if (!controller.signal.aborted) setSuggestions([]);
      }
    };
    // Both at once; each sets its state when its answer is in.
    void (async () => {
      await Promise.all([loadSuggestions(), loadPlaylists(0, controller.signal)]);
    })();
    return () => {
      controller.abort();
      openRequest.current?.abort();
    };
  }, [loadPlaylists]);

  async function loadSongs(playlist: { id: string; name: string }, offset: number) {
    openRequest.current?.abort();
    const controller = new AbortController();
    openRequest.current = controller;
    setOpen((current) =>
      offset > 0 && current?.id === playlist.id
        ? { ...current, loadingMore: true }
        : { id: playlist.id, name: playlist.name, state: "loading", songs: [], next: null, loadingMore: false },
    );
    try {
      const response = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlist.id)}?offset=${offset}`, {
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as {
        name?: string;
        songs?: SongSummary[];
        next?: number | null;
        error?: string;
      } | null;
      if (response.ok && body?.songs) {
        const songs = body.songs;
        setOpen((current) =>
          current?.id !== playlist.id
            ? current
            : {
                ...current,
                name: body.name || current.name,
                state: "ok",
                songs: offset > 0 ? [...current.songs, ...songs] : songs,
                next: body.next ?? null,
                loadingMore: false,
              },
        );
        return;
      }
      const notFound = response.status === 404 && typeof body?.error === "string";
      setOpen((current) =>
        current?.id !== playlist.id
          ? current
          : { ...current, state: notFound ? "not-found" : "failed", message: notFound ? body?.error : PLAYLIST_FAILED, loadingMore: false },
      );
    } catch {
      if (controller.signal.aborted) return;
      setOpen((current) =>
        current?.id !== playlist.id ? current : { ...current, state: "failed", message: PLAYLIST_FAILED, loadingMore: false },
      );
    }
  }

  function morePlaylists(offset: number) {
    setPlaylists((current) => (current.state === "ok" ? { ...current, loadingMore: true, moreFailed: false } : current));
    void loadPlaylists(offset);
  }

  function retryPlaylists() {
    setPlaylists({ state: "loading" });
    void loadPlaylists(0);
  }

  function close() {
    openRequest.current?.abort();
    setOpen(null);
  }

  return { suggestions, playlists, open, morePlaylists, retryPlaylists, loadSongs, close };
}

// The section itself. `hidden` while something is typed (it stays mounted, so
// nothing reloads). `selectedId` as for SongResults (the Midweek Mix).
export function SpotifyShelfView({
  shelf,
  hidden,
  onChoose,
  selectedId,
}: {
  shelf: SpotifyShelf;
  hidden: boolean;
  onChoose: (track: SongSummary, from: ChosenFrom) => void;
  selectedId?: string | null;
}) {
  const { suggestions, playlists, open } = shelf;
  const anyPlaylists = playlists.state !== "hidden" && playlists.state !== "loading";
  if ((suggestions === null || suggestions.length === 0) && !anyPlaylists && !open) return null;

  return (
    <div hidden={hidden} className="mt-2">
      {open ? (
        <PlaylistSongs shelf={shelf} playlist={open} onChoose={onChoose} selectedId={selectedId} />
      ) : (
        <>
          {suggestions !== null && suggestions.length > 0 && (
            <section aria-labelledby="spotify-most-played">
              <h2 id="spotify-most-played" className={`flex items-baseline justify-between px-1 ${CAPS_LABEL}`}>
                Your most played
                <span className="text-text-muted">Last 7 days</span>
              </h2>
              <ul className="mt-2 flex flex-col">
                {suggestions.map(({ track, plays }) => (
                  <li key={track.id}>
                    <SongRow
                      track={track}
                      note={playCountLabel(plays)}
                      selectedId={selectedId}
                      onChoose={() => onChoose(track, "suggestion")}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {anyPlaylists && <PlaylistList shelf={shelf} />}
        </>
      )}
    </div>
  );
}

function PlaylistList({ shelf }: { shelf: SpotifyShelf }) {
  const { playlists } = shelf;
  return (
    <section aria-labelledby="spotify-playlists" className="mt-6">
      <h2 id="spotify-playlists" className={`px-1 ${CAPS_LABEL}`}>
        Your playlists
      </h2>
      {playlists.state === "reconnect" && (
        <a href={reconnectHref()} className={`mt-3 ${SECONDARY_BUTTON}`}>
          Reconnect Spotify to see your playlists
        </a>
      )}
      {playlists.state === "failed" && (
        <Retry message={PLAYLISTS_FAILED} onRetry={shelf.retryPlaylists} />
      )}
      {playlists.state === "ok" && playlists.playlists.length === 0 && (
        <p className="mt-3 px-1 text-sm text-text-muted">No playlists on your Spotify yet.</p>
      )}
      {playlists.state === "ok" && playlists.playlists.length > 0 && (
        <>
          <ul className="mt-2 flex flex-col">
            {playlists.playlists.map((playlist) => (
              <li key={playlist.id}>
                <button
                  type="button"
                  onClick={() => void shelf.loadSongs(playlist, 0)}
                  className="flex min-h-16 w-full items-center gap-3 rounded-[14px] border border-transparent p-2 text-left transition hover:bg-surface active:border-line-strong active:bg-surface-raised"
                >
                  <Cover src={playlist.coverUrl} size={48} className="size-12 rounded-lg" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{playlist.name}</span>
                    <span className="block truncate text-sm text-text-muted">
                      {playlist.songs === 1 ? "1 song" : `${playlist.songs} songs`}
                    </span>
                  </span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
          {playlists.moreFailed && <p className="mt-2 px-1 text-sm text-text-muted">{PLAYLISTS_FAILED}</p>}
          {playlists.next !== null && (
            <ShowMore
              loading={playlists.loadingMore}
              onClick={() => playlists.next !== null && shelf.morePlaylists(playlists.next)}
            />
          )}
        </>
      )}
    </section>
  );
}

function PlaylistSongs({
  shelf,
  playlist,
  onChoose,
  selectedId,
}: {
  shelf: SpotifyShelf;
  playlist: OpenPlaylist;
  onChoose: (track: SongSummary, from: ChosenFrom) => void;
  selectedId?: string | null;
}) {
  return (
    <section aria-labelledby="spotify-playlist-name">
      <button
        type="button"
        onClick={shelf.close}
        className="min-h-11 text-sm font-semibold text-lilac hover:underline"
      >
        ← Back to your playlists
      </button>
      <h2 id="spotify-playlist-name" className="mt-1 truncate px-1 text-lg font-semibold">
        {playlist.name}
      </h2>
      {playlist.state === "loading" && (
        // A turning ring while the songs load (a still one with "reduce
        // motion"), named for screen readers.
        <div role="status" data-playlist-loading className="mt-6 flex justify-center text-lilac">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 motion-safe:animate-spin">
            <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
            <path d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="sr-only">Loading songs</span>
        </div>
      )}
      {playlist.state === "not-found" && <p className="mt-3 px-1 text-sm text-text-muted">{playlist.message}</p>}
      {playlist.state === "failed" && (
        <Retry
          message={playlist.message ?? PLAYLIST_FAILED}
          onRetry={() => void shelf.loadSongs(playlist, 0)}
        />
      )}
      {playlist.state === "ok" && playlist.songs.length === 0 && (
        <p className="mt-3 px-1 text-sm text-text-muted">No songs in this playlist.</p>
      )}
      {playlist.songs.length > 0 && (
        <ul className="mt-2 flex flex-col">
          {playlist.songs.map((track, index) => (
            // A playlist can hold the same song twice.
            <li key={`${track.id}-${index}`}>
              <SongRow track={track} selectedId={selectedId} onChoose={() => onChoose(track, "playlist")} />
            </li>
          ))}
        </ul>
      )}
      {playlist.state === "ok" && playlist.next !== null && (
        <ShowMore
          loading={playlist.loadingMore}
          onClick={() => playlist.next !== null && void shelf.loadSongs(playlist, playlist.next)}
        />
      )}
    </section>
  );
}

// A song, as a search result looks, with an optional note on the right (the
// play count).
function SongRow({
  track,
  note,
  selectedId,
  onChoose,
}: {
  track: SongSummary;
  note?: string;
  selectedId?: string | null;
  onChoose: () => void;
}) {
  const selecting = selectedId !== undefined;
  const selected = selecting && track.id === selectedId;
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={selecting ? selected : undefined}
      className={`flex min-h-16 w-full items-center gap-3 rounded-[14px] border p-2 text-left transition ${
        selected
          ? "border-lilac bg-surface-raised"
          : "border-transparent hover:bg-surface active:border-line-strong active:bg-surface-raised"
      }`}
    >
      <Cover src={track.coverSmallUrl} size={48} className="size-12 rounded-lg" />
      <SongLines track={track} />
      {selected ? <Tick /> : note && <span className="ml-auto shrink-0 pl-2 text-sm text-text-muted">{note}</span>}
    </button>
  );
}

function ShowMore({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={loading} className={`mt-2 w-full ${SECONDARY_BUTTON}`}>
      {loading ? "Loading…" : "Show more"}
    </button>
  );
}

function Retry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 px-1">
      <p className="text-sm text-text-muted">{message}</p>
      <button type="button" onClick={onRetry} className={`shrink-0 ${SECONDARY_BUTTON}`}>
        Try again
      </button>
    </div>
  );
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="ml-auto size-5 shrink-0 text-text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

// Connecting again (to give the playlists permission) comes back to this page.
function reconnectHref(): string {
  const here = typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
  return `/api/spotify/connect?next=${encodeURIComponent(here)}`;
}
