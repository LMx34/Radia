"use client";

import { useId, useMemo, useState, useTransition, type ChangeEvent } from "react";
import { BottomSheet, useCloseSheet } from "@/components/bottom-sheet";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { INPUT_CLASS } from "@/components/form-parts";
import { HEART } from "@/features/posts/likes";
import { saveWeekToSpotify, type SaveWeekState } from "@/features/spotify/actions";
import { coverFromFile } from "@/features/spotify/cover";
import { SpotifyLogo } from "@/features/spotify/logo";
import { PLAYLIST_NAME_MAX, checkPlaylistName, type WeekSong } from "@/features/spotify/save-week";

// "Turn into a playlist" on the Feed and a group's page (save-week-section.tsx
// decides whether it shows). It opens a sheet in three stages: (1) the
// playlist's name and an optional cover, (2) private or public, (3) which of
// the week's songs go in (all ticked to start with, a heart on the ones you
// liked, and "Liked only" to show just those). Creating makes a new playlist
// in the person's own Spotify every time, then offers to open it. Closing the
// sheet forgets what was entered.

const STAGES = ["Name your playlist", "Who can see it?", "Choose the songs"] as const;

export function SaveWeekButton({
  revealAt,
  groupId,
  defaultName,
  songs,
  canUploadCover,
  here,
}: {
  revealAt: string;
  groupId: string | null;
  defaultName: string;
  songs: WeekSong[];
  canUploadCover: boolean;
  here: string; // the page to come back to after reconnecting
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-line-strong px-3.5 text-sm font-semibold text-text transition hover:-translate-y-0.5 hover:border-focus hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac active:translate-y-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      >
        <SpotifyLogo className="size-5" />
        Turn into a playlist
      </button>
      {open && (
        <CreateSheet
          revealAt={revealAt}
          groupId={groupId}
          defaultName={defaultName}
          songs={songs}
          canUploadCover={canUploadCover}
          here={here}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

type Cover = { base64: string; preview: string };

function CreateSheet({
  revealAt,
  groupId,
  defaultName,
  songs,
  canUploadCover,
  here,
  onClose,
}: {
  revealAt: string;
  groupId: string | null;
  defaultName: string;
  songs: WeekSong[];
  canUploadCover: boolean;
  here: string;
  onClose: () => void;
}) {
  const [stage, setStage] = useState(0);
  const [name, setName] = useState(defaultName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [cover, setCover] = useState<Cover | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(songs.map((song) => song.trackId)));
  const [result, setResult] = useState<SaveWeekState>({ saved: null, error: null });
  const [creating, startCreating] = useTransition();

  const done = result.saved !== null;
  const title = done ? "Playlist made" : STAGES[stage];

  function next() {
    if (stage === 0) {
      const checked = checkPlaylistName(name);
      if (!checked.ok) {
        setNameError(checked.error === "empty" ? "Give your playlist a name." : `Keep the name to ${PLAYLIST_NAME_MAX} characters.`);
        return;
      }
      setNameError(null);
    }
    setStage((current) => Math.min(current + 1, STAGES.length - 1));
  }

  function create() {
    const form = new FormData();
    form.set("revealAt", revealAt);
    if (groupId) form.set("groupId", groupId);
    form.set("name", name);
    form.set("visibility", isPublic ? "public" : "private");
    // In the list's order; the server keeps the Feed's order either way.
    for (const song of songs) if (chosen.has(song.trackId)) form.append("trackId", song.trackId);
    form.set("cover", cover?.base64 ?? "");
    startCreating(async () => {
      setResult(await saveWeekToSpotify(result, form));
    });
  }

  const footer = done ? (
    <DoneButton />
  ) : (
    <div className="flex items-center gap-2">
      {stage > 0 && (
        <button type="button" onClick={() => setStage(stage - 1)} disabled={creating} className={`${SECONDARY_BUTTON} min-h-12 flex-1`}>
          Back
        </button>
      )}
      {stage < STAGES.length - 1 ? (
        <button type="button" onClick={next} className={`${PRIMARY_BUTTON} flex-1`}>
          Next
        </button>
      ) : (
        <button type="button" onClick={create} disabled={creating || chosen.size === 0} className={`${PRIMARY_BUTTON} flex-[2]`}>
          {creating ? "Creating…" : "Create playlist"}
        </button>
      )}
    </div>
  );

  return (
    <BottomSheet title={title} onClose={onClose} footer={footer} tall={!done && stage === 2}>
      {done ? (
        <Made url={result.saved!.url} coverFailed={result.saved!.coverFailed} />
      ) : (
        <div className="pt-1">
          <p className="text-center text-xs font-medium tracking-[0.5px] text-text-muted" aria-live="polite">
            {stage + 1} of {STAGES.length}
          </p>
          {stage === 0 && (
            <NameStage
              name={name}
              onName={(value) => {
                setName(value);
                if (nameError) setNameError(null);
              }}
              nameError={nameError}
              cover={cover}
              onCover={setCover}
              canUploadCover={canUploadCover}
              here={here}
            />
          )}
          {stage === 1 && <PrivacyStage isPublic={isPublic} onChange={setIsPublic} />}
          {stage === 2 && <SongsStage songs={songs} chosen={chosen} onChosen={setChosen} />}
          {result.error && (
            <p className="mt-3 text-center text-sm text-rose-tint-text" role="alert">
              {result.error}
            </p>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

function DoneButton() {
  const close = useCloseSheet();
  return (
    <button type="button" onClick={close} className={`${SECONDARY_BUTTON} min-h-12 w-full`}>
      Done
    </button>
  );
}

function Made({ url, coverFailed }: { url: string; coverFailed: boolean }) {
  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center" role="status">
      <SpotifyLogo className="size-12" />
      <p className="text-sm text-text-muted">It’s in your Spotify now.</p>
      {coverFailed && <p className="text-sm text-rose-tint-text">Playlist made, but the cover couldn’t be added.</p>}
      <a href={url} target="_blank" rel="noopener noreferrer" className={`${PRIMARY_BUTTON} w-full`}>
        Open in Spotify
      </a>
    </div>
  );
}

function NameStage({
  name,
  onName,
  nameError,
  cover,
  onCover,
  canUploadCover,
  here,
}: {
  name: string;
  onName: (value: string) => void;
  nameError: string | null;
  cover: Cover | null;
  onCover: (cover: Cover | null) => void;
  canUploadCover: boolean;
  here: string;
}) {
  const nameId = useId();
  const errorId = useId();
  const fileId = useId();
  const [coverError, setCoverError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setReading(true);
    setCoverError(null);
    const made = await coverFromFile(file);
    setReading(false);
    if (made) onCover({ base64: made, preview: `data:image/jpeg;base64,${made}` });
    else {
      onCover(null);
      setCoverError("That image couldn’t be used. Try another.");
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-5">
      <div>
        <label htmlFor={nameId} className="mb-1.5 block text-sm font-medium">
          Playlist name
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(event) => onName(event.target.value)}
          maxLength={PLAYLIST_NAME_MAX + 20}
          autoComplete="off"
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? errorId : undefined}
          className={INPUT_CLASS}
        />
        {nameError && (
          <p id={errorId} className="mt-1.5 text-sm text-rose-tint-text" role="alert">
            {nameError}
          </p>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium">Cover</p>
        {canUploadCover ? (
          <div className="flex items-center gap-4">
            <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-raised">
              {cover ? (
                // A data: URL the browser made itself, so next/image adds nothing.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cover.preview} alt="Your playlist cover" className="size-full object-cover" />
              ) : (
                <SpotifyLogo className="size-8 opacity-60" />
              )}
            </div>
            <div className="flex flex-col items-start gap-1">
              <label htmlFor={fileId} className={`${SECONDARY_BUTTON} cursor-pointer text-sm`}>
                {reading ? "Reading…" : cover ? "Change cover" : "Add a cover"}
              </label>
              <input
                id={fileId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={pickFile}
                className="sr-only"
              />
              {cover && (
                <button
                  type="button"
                  onClick={() => onCover(null)}
                  className="min-h-11 px-1 text-sm font-semibold text-lilac hover:underline"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        ) : (
          // A plain link: it's an API route that goes on to Spotify.
          <a
            href={`/api/spotify/connect?next=${encodeURIComponent(here)}`}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline"
          >
            Reconnect Spotify to add a cover
          </a>
        )}
        {coverError && (
          <p className="mt-1.5 text-sm text-rose-tint-text" role="alert">
            {coverError}
          </p>
        )}
      </div>
    </div>
  );
}

function PrivacyStage({ isPublic, onChange }: { isPublic: boolean; onChange: (isPublic: boolean) => void }) {
  const name = useId();
  const options = [
    { value: false, label: "Private", line: "Only you can see it on Spotify." },
    { value: true, label: "Public", line: "Anyone can find it on your Spotify profile." },
  ];
  return (
    <fieldset className="mt-3 flex flex-col gap-2">
      <legend className="sr-only">Who can see it</legend>
      {options.map((option) => {
        const selected = option.value === isPublic;
        return (
          <label
            key={option.label}
            className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-[18px] border px-4 py-3 transition ${selected ? "border-lilac bg-lilac-tint" : "border-line hover:bg-surface-raised"}`}
          >
            <input
              type="radio"
              name={name}
              checked={selected}
              onChange={() => onChange(option.value)}
              className="size-5 shrink-0 accent-lilac"
            />
            <span>
              <span className="block font-semibold">{option.label}</span>
              <span className="block text-sm text-text-muted">{option.line}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function SongsStage({
  songs,
  chosen,
  onChosen,
}: {
  songs: WeekSong[];
  chosen: Set<string>;
  onChosen: (chosen: Set<string>) => void;
}) {
  const [likedOnly, setLikedOnly] = useState(false);
  const anyLiked = useMemo(() => songs.some((song) => song.liked), [songs]);
  // "Liked only" only hides rows: ticked songs it hides still go in.
  const shown = likedOnly && anyLiked ? songs.filter((song) => song.liked) : songs;
  const allChosen = chosen.size === songs.length;

  function toggle(trackId: string) {
    const next = new Set(chosen);
    if (next.has(trackId)) next.delete(trackId);
    else next.add(trackId);
    onChosen(next);
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-text-muted" aria-live="polite">
          {chosen.size} of {songs.length} {songs.length === 1 ? "song" : "songs"}
        </p>
        <div className="flex items-center gap-1">
          {anyLiked && (
            <button
              type="button"
              aria-pressed={likedOnly}
              onClick={() => setLikedOnly(!likedOnly)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition ${likedOnly ? "bg-lilac-tint text-lilac-tint-text" : "text-text-muted hover:text-text"}`}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 text-rose">
                <path d={HEART} fill={likedOnly ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" />
              </svg>
              Liked only
            </button>
          )}
          <button
            type="button"
            onClick={() => onChosen(allChosen ? new Set() : new Set(songs.map((song) => song.trackId)))}
            className="min-h-11 rounded-full px-3 text-sm font-semibold text-lilac hover:underline"
          >
            {allChosen ? "Deselect all" : "Select all"}
          </button>
        </div>
      </div>
      <ul className="mt-1 flex flex-col">
        {shown.map((song) => (
          <li key={song.trackId}>
            <SongRow song={song} checked={chosen.has(song.trackId)} onToggle={() => toggle(song.trackId)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SongRow({ song, checked, onToggle }: { song: WeekSong; checked: boolean; onToggle: () => void }) {
  return (
    <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl px-1 py-2 transition hover:bg-surface-raised">
      <input type="checkbox" checked={checked} onChange={onToggle} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`grid size-6 shrink-0 place-items-center rounded-md border-2 transition peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-lilac ${checked ? "border-lilac bg-lilac text-on-lilac" : "border-line-strong"}`}
      >
        {checked && (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </span>
      {song.artworkUrl ? (
        // Spotify's artwork, as small as it gets; next/image would only re-encode it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={song.artworkUrl} alt="" className="size-11 shrink-0 rounded-md object-cover" loading="lazy" />
      ) : (
        <span aria-hidden="true" className="size-11 shrink-0 rounded-md bg-surface-raised" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{song.title}</span>
        <span className="block truncate text-sm text-text-muted">{song.artist}</span>
      </span>
      {song.liked && (
        <svg viewBox="0 0 24 24" role="img" aria-label="You liked this" className="size-5 shrink-0 text-rose">
          <path d={HEART} fill="currentColor" />
        </svg>
      )}
    </label>
  );
}
