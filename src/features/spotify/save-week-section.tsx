import { getCurrentUser } from "@/features/auth/current-user";
import { SaveWeekButton } from "@/features/spotify/save-week-button";
import { getWeekSaveStatus, type WeekTarget } from "@/features/spotify/save-week-server";

// The Feed's and a group page's "Turn into a playlist", beside the heading:
// nothing for anyone not connected (or with the switch off, or nothing to
// save), a reconnect link for a connection without permission to make
// playlists, otherwise the button and its sheet. `here` is the page to come
// back to after reconnecting.
export async function SaveWeek({ target, here }: { target: WeekTarget; here: string }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const status = await getWeekSaveStatus(user.id, target);
  if (status.kind === "hidden") return null;
  if (status.kind === "reconnect") {
    return (
      // A plain link: it's an API route that goes on to Spotify.
      <a
        href={`/api/spotify/connect?next=${encodeURIComponent(here)}`}
        className="ml-auto inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-lilac hover:underline"
      >
        Reconnect Spotify to save playlists
      </a>
    );
  }
  return (
    <SaveWeekButton
      revealAt={status.revealAt}
      groupId={target.kind === "group" ? target.groupId : null}
      defaultName={status.defaultName}
      songs={status.songs}
      canUploadCover={status.canUploadCover}
      here={here}
    />
  );
}
