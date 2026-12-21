"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { findGifs } from "@/features/gifs/actions";
import { readRecentGifs } from "@/features/gifs/recent";
import { gifSize, gifUrls, type CommentGif } from "@/lib/gifs";

// The GIF picker (Lewis, 21 December 2026): a slide-up sheet with a search
// bar, Trending | Recent tabs and a two-column grid. It always opens on
// Trending (GIPHY's trending GIFs). Typing searches GIPHY once you pause,
// and each search is asked for once while the sheet is open. Recent is the
// GIFs you've posted from this device. Tapping a GIF chooses it and closes
// the sheet.
const PAUSE_MS = 450;
const MAX_QUERY = 50;

type Results = { status: "loading" } | { status: "ready"; gifs: CommentGif[] } | { status: "error"; message: string };

export function GifPicker({ onChoose, onClose }: { onChoose: (gif: CommentGif) => void; onClose: () => void }) {
  const [tab, setTab] = useState<"trending" | "recent">("trending");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results>({ status: "loading" });
  const [recent] = useState<CommentGif[]>(() => readRecentGifs());
  const cache = useRef(new Map<string, CommentGif[]>());
  const inFlight = useRef(new Map<string, ReturnType<typeof findGifs>>());
  const latest = useRef("");
  const searchId = useId();

  const search = query.trim().slice(0, MAX_QUERY);
  // Searching shows the search's results whichever tab is chosen; with no
  // search, Recent needs nothing from GIPHY.
  const needsGiphy = search !== "" || tab === "trending";

  useEffect(() => {
    if (!needsGiphy) return;
    latest.current = search;
    const cached = cache.current.get(search);
    if (cached) {
      setResults({ status: "ready", gifs: cached });
      return;
    }
    setResults({ status: "loading" });
    const timer = setTimeout(
      async () => {
        // The same search already on its way is waited for, not sent again.
        let asking = inFlight.current.get(search);
        if (!asking) {
          asking = findGifs(search).catch(() => ({ error: "GIFs aren't loading right now. Try again in a bit." }));
          inFlight.current.set(search, asking);
        }
        const found = await asking;
        inFlight.current.delete(search);
        // Kept even if a newer search has started, so going back to it
        // doesn't ask again. Failures aren't kept, so they can be retried.
        if (!("error" in found)) cache.current.set(search, found.gifs);
        // A newer search has started since: this one's results are old.
        if (latest.current !== search) return;
        if ("error" in found) {
          setResults({ status: "error", message: found.error });
        } else {
          setResults({ status: "ready", gifs: found.gifs });
        }
      },
      search ? PAUSE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [search, needsGiphy]);

  return (
    <BottomSheet title="GIFs" tall onClose={onClose}>
      <div className="sticky -top-2 z-10 -mx-4 bg-surface px-4 pt-1 pb-2">
        <label className="sr-only" htmlFor={searchId}>
          Search GIFs
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            // Never posts the comment box around it.
            if (event.key === "Enter") event.preventDefault();
          }}
          maxLength={100}
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Search GIPHY"
          className="h-11 w-full rounded-full border border-line-strong bg-bg px-4 text-base text-text outline-none placeholder:text-text-muted focus:border-focus"
        />
        <div className="mt-2 flex gap-2" role="group" aria-label="Which GIFs">
          <Tab label="Trending" chosen={tab === "trending"} onClick={() => setTab("trending")} />
          <Tab label="Recent" chosen={tab === "recent"} onClick={() => setTab("recent")} />
        </div>
      </div>
      {needsGiphy ? (
        <GiphyResults results={results} onChoose={onChoose} />
      ) : recent.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-muted">GIFs you send will show up here.</p>
      ) : (
        <GifGrid gifs={recent} onChoose={onChoose} />
      )}
      <p className="pt-3 text-center text-[0.6875rem] font-semibold tracking-wide text-text-muted">Powered by GIPHY</p>
    </BottomSheet>
  );
}

function Tab({ label, chosen, onClick }: { label: string; chosen: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={`min-h-11 rounded-full px-4 text-sm font-semibold transition active:scale-95 ${chosen ? "bg-lilac text-on-lilac" : "text-text-muted hover:text-text"}`}
    >
      {label}
    </button>
  );
}

function GiphyResults({ results, onChoose }: { results: Results; onChoose: (gif: CommentGif) => void }) {
  if (results.status === "loading") {
    return (
      <p role="status" className="py-8 text-center text-sm text-text-muted">
        Loading GIFs…
      </p>
    );
  }
  if (results.status === "error") {
    return (
      <p role="status" className="py-8 text-center text-sm text-text-muted">
        {results.message}
      </p>
    );
  }
  if (results.gifs.length === 0) {
    return <p className="py-8 text-center text-sm text-text-muted">No GIFs found.</p>;
  }
  return <GifGrid gifs={results.gifs} onChoose={onChoose} />;
}

// Two columns, each filled top to bottom, so GIFs keep their shapes.
function GifGrid({ gifs, onChoose }: { gifs: CommentGif[]; onChoose: (gif: CommentGif) => void }) {
  const close = useCloseSheet();
  const columns: CommentGif[][] = [[], []];
  const heights = [0, 0];
  for (const gif of gifs) {
    const shorter = heights[0]! <= heights[1]! ? 0 : 1;
    columns[shorter]!.push(gif);
    heights[shorter]! += gif.height / gif.width;
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {columns.map((column, index) => (
        <div key={index} className="flex flex-col gap-2">
          {column.map((gif) => {
            const { width, height } = gifSize(gif.width, gif.height);
            const urls = gifUrls(gif.id);
            return (
              <button
                key={gif.id}
                type="button"
                data-part="gif-choice"
                onClick={() => {
                  onChoose(gif);
                  close();
                }}
                aria-label={gif.title || "GIF"}
                className="block min-h-11 w-full overflow-hidden rounded-lg bg-surface-raised transition active:scale-[0.97] motion-reduce:transition-none"
                style={{ aspectRatio: `${width} / ${height}` }}
              >
                <picture>
                  <source media="(prefers-reduced-motion: reduce)" srcSet={urls.still} />
                  <img
                    src={urls.animated}
                    alt=""
                    width={width}
                    height={height}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    className="block h-full w-full object-cover"
                  />
                </picture>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
