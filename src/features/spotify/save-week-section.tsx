import { getCurrentUser } from "@/features/auth/current-user";
import { SaveWeekButton } from "@/features/spotify/save-week-button";
import { getWeekSaveStatus, type WeekTarget } from "@/features/spotify/save-week-server";

// The Feed's and a group page's "Save to Spotify": nothing for anyone not
// connected (or with the switch off, or nothing to save), a reconnect link for
// a connection without permission to make playlists, otherwise the button.
// `here` is the page to come back to after reconnecting.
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
        className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-lilac hover:underline"
      >
        Reconnect Spotify to save playlists
      </a>
    );
  }
  return (
    <SaveWeekButton
      revealAt={status.revealAt}
      groupId={target.kind === "group" ? target.groupId : null}
      savedUrl={status.saved?.url ?? null}
    />
  );
}
