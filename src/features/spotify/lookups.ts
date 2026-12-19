import "server-only";
import { startServerTiming } from "@/features/analytics/server-timing";
import type { TimingKind } from "@/features/analytics/timings";
import { getSpotifyAccess } from "@/features/spotify/session";
import type { SongDetails } from "@/lib/music/schema";
import { music, MusicError, type LookupFailure, type SongPreviews, type SongSummary } from "@/lib/music/service";

// Getting songs for a signed-in person: the picker's search (/api/search) and
// the lookup when a pick or Midweek Mix answer is saved.
//
// - Connected to Spotify (and the feature switched on): Spotify is asked with
//   their own access token, so the searches count against the Spotify OAuth
//   app's quota rather than the live search app's, and Spotify searches their
//   own country's catalogue first.
// - Otherwise: Radia's own keys, exactly as before.
// - No fallback (Ben, 17 December 2026): if their connection can't give a
//   token, or Spotify refuses or fails a call made with it, the lookup fails
//   and they see the usual error. It's never retried with Radia's keys. A
//   connection Spotify no longer accepts is removed (session.ts), so their
//   next lookup uses Radia's keys.
// - Each lookup records one server timing for the admin centre, after the
//   answer has gone: song-search-server or song-lookup-server, with a detail
//   naming the source and, on failure, why (lookupDetail).

type Source = "user" | "app";

// Stub for /feature no-app-spotify-keys: replaced by the implementation.
export class SpotifyNotConnectedError extends Error {}

// Stub for /feature no-app-spotify-keys: replaced by the implementation.
export async function findPreviewsFor(userId: string, id: string): Promise<SongPreviews | null> {
  void userId;
  void id;
  return null;
}

// A timing's detail: "user" or "app" on success, otherwise
// "<source>-<reason>" (user-expired, user-quota, app-rate-limited…).
export function lookupDetail(source: Source, failure: LookupFailure | null): string {
  return failure === null ? source : `${source}-${failure}`;
}

export async function searchSongsFor(userId: string, query: string): Promise<SongSummary[]> {
  return lookUp("song-search-server", userId, (userToken) =>
    // Called exactly as before when it's Radia's keys.
    userToken === undefined ? music.search(query) : music.search(query, { userToken }),
  );
}

export async function getSongFor(
  userId: string,
  id: string,
  options?: { previous?: SongDetails | null },
): Promise<SongDetails | null> {
  return lookUp("song-lookup-server", userId, (userToken) => {
    if (userToken !== undefined) return music.getSong(id, { ...options, userToken });
    return options === undefined ? music.getSong(id) : music.getSong(id, options);
  });
}

async function lookUp<T>(kind: TimingKind, userId: string, ask: (userToken: string | undefined) => Promise<T>): Promise<T> {
  const finished = startServerTiming(kind);
  const access = await getSpotifyAccess(userId);

  if (access.kind === "failed") {
    await finished(false, lookupDetail("user", access.reason));
    throw new MusicError("The person's Spotify connection couldn't give a token", { reason: access.reason });
  }

  const source: Source = access.kind === "token" ? "user" : "app";
  try {
    const answer = await ask(access.kind === "token" ? access.token : undefined);
    await finished(true, lookupDetail(source, null));
    return answer;
  } catch (error) {
    const failure = failureFor(source, error);
    await finished(false, lookupDetail(source, failure));
    if (error instanceof MusicError && error.reason !== failure) {
      throw new MusicError(error.message, { cause: error.cause, reason: failure });
    }
    throw error;
  }
}

// Why a lookup failed. "expired" is only ever the person's token: a 401 to
// Radia's own token is just an error.
function failureFor(source: Source, error: unknown): LookupFailure {
  const reason = error instanceof MusicError ? error.reason : "error";
  return source === "app" && reason === "expired" ? "error" : reason;
}
