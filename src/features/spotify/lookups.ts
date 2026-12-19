import "server-only";
import { startServerTiming } from "@/features/analytics/server-timing";
import type { TimingKind } from "@/features/analytics/timings";
import { getSpotifyAccess } from "@/features/spotify/session";
import type { SongDetails } from "@/lib/music/schema";
import { music, MusicError, type LookupFailure, type SongPreviews, type SongSummary } from "@/lib/music/service";

// Getting songs for a signed-in person: the picker's search (/api/search),
// a search result's preview (/api/previews/song/<id>), and the lookup when a
// pick or Midweek Mix answer is saved.
//
// - Spotify is only ever asked with the person's own access token, from their
//   Spotify connection. Radia has no Spotify keys of its own (Ben, 19
//   December 2026), so searches count against the Spotify OAuth app's quota,
//   and Spotify searches the person's own country's catalogue first.
// - Not connected (or the feature switched off): SpotifyNotConnectedError,
//   and nothing is asked and no timing recorded. The picker then asks them to
//   connect.
// - A connection Spotify no longer accepts (its refresh is refused, or the
//   tokens can't be decrypted) is removed (session.ts) and counts as not
//   connected too.
// - Any other failure (reading the connection, a refresh's network error,
//   Spotify failing the call): MusicError, the usual "try again" error.
// - Each search or save lookup that asks Spotify (its token endpoint
//   included) records one server timing for the admin centre, after the
//   answer has gone: song-search-server or song-lookup-server, with a detail
//   of "user" or, on failure, "user-<reason>" (lookupDetail). Not connected
//   records none. Preview lookups record none, as before.

// Thrown when the person isn't connected to Spotify, so the song can't be
// looked up at all.
export class SpotifyNotConnectedError extends Error {
  constructor(message = "The person isn't connected to Spotify") {
    super(message);
    this.name = "SpotifyNotConnectedError";
  }
}

// A timing's detail: "user" on success, otherwise "user-<reason>"
// (user-expired, user-quota, user-rate-limited, user-error).
export function lookupDetail(source: "user", failure: LookupFailure | null): string {
  return failure === null ? source : `${source}-${failure}`;
}

export async function searchSongsFor(userId: string, query: string): Promise<SongSummary[]> {
  return lookUp("song-search-server", userId, (userToken) => music.search(query, { userToken }));
}

export async function getSongFor(
  userId: string,
  id: string,
  options?: { previous?: SongDetails | null },
): Promise<SongDetails | null> {
  return lookUp("song-lookup-server", userId, (userToken) => music.getSong(id, { ...options, userToken }));
}

// A search result's previews (before it's picked), looked up with the
// person's own token. Nothing is stored.
export async function findPreviewsFor(userId: string, id: string): Promise<SongPreviews | null> {
  return lookUp(null, userId, (userToken) => music.findPreviews(id, { userToken }));
}

async function lookUp<T>(kind: TimingKind | null, userId: string, ask: (userToken: string) => Promise<T>): Promise<T> {
  const finished = kind === null ? null : startServerTiming(kind);
  const access = await getSpotifyAccess(userId);
  // Nobody was asked, so there's nothing to time.
  if (access.kind === "not-connected") throw new SpotifyNotConnectedError();
  if (access.kind === "failed") {
    await finished?.(false, lookupDetail("user", access.reason));
    if (access.reason === "expired") throw new SpotifyNotConnectedError("The person's Spotify connection was removed");
    throw new MusicError("The person's Spotify connection couldn't give a token", { reason: access.reason });
  }

  try {
    const answer = await ask(access.token);
    await finished?.(true, lookupDetail("user", null));
    return answer;
  } catch (error) {
    const failure = error instanceof MusicError ? error.reason : "error";
    await finished?.(false, lookupDetail("user", failure));
    throw error;
  }
}
