import "server-only";
import { getCurrentUser } from "@/features/auth/current-user";
import { SpotifyLogo } from "@/features/spotify/logo";
import { getSpotifyAccessToken } from "@/features/spotify/session";
import { getProfilePicture } from "@/features/spotify/spotify-accounts";

const SIZE = "size-11 shrink-0 rounded-full";

// Settings' picture beside "Connected as …": the connected Spotify account's
// own profile picture, asked of Spotify each time with the person's own
// connection (Radia doesn't keep it). Spotify's logo if the account has no
// picture, or if Spotify can't be asked.
export async function SpotifyPicture() {
  const user = await getCurrentUser();
  const token = user ? await getSpotifyAccessToken(user.id) : null;
  const picture = token ? await getProfilePicture(token) : null;
  if (!picture) return <SpotifyLogo className={SIZE} />;
  return (
    // Spotify's profile pictures come from several image hosts (its own and
    // Facebook's), so this is a plain image rather than Next's.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={picture}
      alt=""
      width={44}
      height={44}
      referrerPolicy="no-referrer"
      data-spotify-picture
      className={`${SIZE} bg-surface-raised object-cover`}
    />
  );
}

// While the picture loads: a plain circle the same size.
export function SpotifyPicturePlaceholder() {
  return <span aria-hidden="true" className={`block ${SIZE} bg-surface-raised`} />;
}
