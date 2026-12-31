"use client";

import { useActionState, useState } from "react";
import { Actions, PrimaryButton, StepLead, StepTitle } from "@/features/first-run/parts";
import { CornerButton, FullScreenWindow } from "@/features/first-run/window";
import { saveFirstPick, type FirstPickState } from "@/features/pick/actions";
import { ConfirmSong } from "@/features/pick/confirm";
import { Cover, SongResults, SongSearchBox, useSongSearch } from "@/features/pick/search";
import { bringSearchToTop } from "@/lib/keyboard";
import type { SongSummary } from "@/lib/music/service";

// The end of onboarding: "Pick your first song", for the upcoming reveal
// (never the Midweek Mix). It's the song picker's own search and confirm
// screen, then "You’re locked in". Saving marks onboarding as done.
export function FirstSong({
  revealLabel,
  onNotNow,
  onFinish,
}: {
  revealLabel: string;
  onNotNow: () => void;
  onFinish: () => void;
}) {
  // Kept here, so the search and its results are still there after Back.
  const search = useSongSearch();
  const [chosen, setChosen] = useState<SongSummary | null>(null);
  const [state, formAction, pending] = useActionState<FirstPickState, FormData>(saveFirstPick, {});
  // The song an error belongs to, so choosing another starts clean.
  const [failedSong, setFailedSong] = useState<string | null>(null);

  if (chosen && state.savedFor) {
    return (
      <FullScreenWindow kind="first-song" screen="saved" onBack={onFinish}>
        <div className="mt-16 flex flex-col items-center">
          <Cover src={chosen.coverSmallUrl} size={160} className="size-40 rounded-[18px] shadow-xl shadow-black/40" />
          <StepTitle>You’re locked in</StepTitle>
          <StepLead>
            {chosen.title} by {chosen.artists} is revealed on {state.savedFor}. You can change it until then.
          </StepLead>
        </div>
        <Actions>
          <PrimaryButton onClick={onFinish}>Go to Home</PrimaryButton>
        </Actions>
      </FullScreenWindow>
    );
  }

  if (chosen) {
    // Not while it's saving: the answer would have nowhere to show.
    const back = () => {
      if (!pending) setChosen(null);
    };
    return (
      <FullScreenWindow kind="first-song" screen="confirm" onBack={back}>
        <h2 id="setup-title" tabIndex={-1} className="sr-only">
          Your first song
        </h2>
        {/* The confirm screen is laid out for the app's 16px side padding. */}
        <div className="-mx-1">
          <ConfirmSong
            key={chosen.id}
            track={chosen}
            revealLabel={revealLabel}
            error={failedSong === chosen.id ? state.error : undefined}
            pending={pending}
            formAction={(formData) => {
              setFailedSong(chosen.id);
              formAction(formData);
            }}
            onBack={back}
          />
        </div>
      </FullScreenWindow>
    );
  }

  return (
    <FullScreenWindow
      kind="first-song"
      screen="search"
      corner={<CornerButton onClick={onNotNow}>Not now</CornerButton>}
      onBack={onNotNow}
    >
      <StepTitle>Pick your first song</StepTitle>
      <StepLead>For the reveal on {revealLabel}.</StepLead>
      <div className="mt-6">
        <SongSearchBox
          search={search}
          id="first-song-search"
          label="Search Spotify"
          onFocus={(event) => bringSearchToTop(event.currentTarget)}
        />
      </div>
      <SongResults
        search={search}
        previews
        onChoose={(track) => {
          setFailedSong(null);
          setChosen(track);
        }}
      />
    </FullScreenWindow>
  );
}
