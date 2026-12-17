"use client";

import { useActionState } from "react";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { saveWeekToSpotify, type SaveWeekState } from "@/features/spotify/actions";

// "Save to Spotify" on the Feed and a group's page (save-week.tsx decides
// whether it shows). Saving makes or updates a private playlist of the
// week's picks in the person's own Spotify, then offers to open it.

export function SaveWeekButton({
  revealAt,
  groupId,
  savedUrl,
}: {
  revealAt: string;
  groupId: string | null;
  savedUrl: string | null;
}) {
  const [state, save, saving] = useActionState<SaveWeekState, FormData>(saveWeekToSpotify, { saved: null, error: null });
  const url = state.saved?.url ?? savedUrl;
  const justSaved = state.saved !== null;

  return (
    <form action={save} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="revealAt" value={revealAt} />
      {groupId && <input type="hidden" name="groupId" value={groupId} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {justSaved ? (
          <p className="flex min-h-11 items-center text-sm font-semibold" role="status">
            Saved to Spotify
          </p>
        ) : (
          <button type="submit" disabled={saving} className={`${SECONDARY_BUTTON} text-sm`}>
            {saving ? "Saving…" : url ? "Update on Spotify" : "Save to Spotify"}
          </button>
        )}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline"
          >
            Open in Spotify
          </a>
        )}
      </div>
      {state.error && (
        <p className="text-sm text-rose-tint-text" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
